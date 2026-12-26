import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { addDays, mondayOf, timeInZurich, todayInZurich } from "@/domain/dates";
import { getPantry } from "@/server/pantry";
import { getWeek } from "@/server/plan";
import { getQuickCheck } from "@/server/quick-check";
import { changeRange, createList, getActiveList } from "@/server/shopping";
import { startDatabase } from "../integration/auth-helpers";
import { addItem, expectRight } from "../integration/list-helpers";
import { moveIn, type Need, now } from "./household";

/**
 * A household plans on Saturday, makes a list and shops, shops again on Wednesday, and eats every day. After 52
 * weeks, this has to be true. The figures leave room for chance: the order of some things follows random IDs.
 * `npm run test:year` prints them, to compare them before and after a change of the rules for the stock or the
 * list, and `YEAR_SEED` takes another household.
 *
 * - new: makes a list for the whole week, and answers the quick check first.
 * - unanswered: the same without any answer. More is missed, and more is listed that is there.
 * - extended: makes a list up to Wednesday with the quick check, and on Wednesday extends it to Sunday.
 */
const PROMISES = {
  new: { missedPerWeek: 1, missedOnWednesday: 8, needlessPerWeek: 7, questionsPerWeek: 17, overstated: 4, kilobytes: 25 },
  unanswered: { missedPerWeek: 2, missedOnWednesday: 8, needlessPerWeek: 12, questionsPerWeek: 0, overstated: 4, kilobytes: 25 },
  extended: { missedPerWeek: 1, missedOnWednesday: 9, needlessPerWeek: 7, questionsPerWeek: 17, overstated: 4, kilobytes: 25 },
} satisfies Record<string, Figures>;
type Figures = {
  /** Foods that the plan needs, that are truly short at home, and that the list says nothing about. */
  missedPerWeek: number;
  /** The same on Wednesday, for the days up to Sunday. Most of it was eaten beside the plan since Saturday, which nobody records. */
  missedOnWednesday: number;
  /** Foods on the new list of which there is truly enough at home. */
  needlessPerWeek: number;
  questionsPerWeek: number;
  /** Foods of which the stock is sure at the end of the year that there are over 100 g more than there are. */
  overstated: number;
  /** What a phone loads whenever it asks for the list, in the last week as in the first. */
  kilobytes: number;
};
const WEEKS = Number(process.env.YEAR_WEEKS ?? 52);
const SEED = Number(process.env.YEAR_SEED ?? 1);

vi.mock("@/server/open-food-facts", () => ({
  lookupOpenFoodFacts: async () => {
    throw new Error("The year test never asks Open Food Facts");
  },
}));

let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(async () => {
  vi.useRealTimers();
  await database.stop();
});

test.each(["new", "unanswered", "extended"] as const)("a year with a list that is %s", async (kind) => {
  const lastSaturday = addDays(mondayOf(todayInZurich()), -2);
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(addDays(lastSaturday, -7 * WEEKS), "08:00") });
  const first = todayInZurich();
  const home = await moveIn(SEED);
  const { ctx } = home;
  const weeks: { missed: string[]; missedOnWednesday: string[]; needless: string[]; questions: number; extra: number; kilobytes: number }[] = [];

  /** Before somebody shops with it: what the list says, beside what is truly needed and there. */
  async function compare(until: string) {
    const { items } = (await getActiveList(ctx))!;
    const listed = new Set(items.filter(({ state }) => state === "needed").map(({ foodId }) => foodId));
    const isShort = ({ grams, there }: Need) => there < grams * 0.9;
    const wrong = home.needs(until).filter((need) => isShort(need) !== listed.has(need.food.id));
    const { missed = [], needless = [] } = Object.groupBy(wrong, (need) => (isShort(need) ? "missed" : "needless"));
    return { missed: missed.map(({ food }) => food.name), needless: needless.map(({ food }) => food.name) };
  }

  for (let week = 0; week < WEEKS; week++) {
    const saturday = addDays(first, 7 * week);
    const sunday = addDays(saturday, 8);
    const until = kind === "extended" ? addDays(saturday, 4) : sunday;
    now(saturday, "09:00");
    await home.planWeek(addDays(saturday, 2));

    const asked = kind === "unanswered" ? [] : await getQuickCheck(ctx, { endDate: until });
    for (const question of asked) await home.answer(question, until);
    const active = await getActiveList(ctx);
    await createList(ctx, { endDate: until, carryOver: true, replaces: active?.id ?? null });

    const list = (await getActiveList(ctx))!;
    const facts = {
      ...(await compare(until)),
      missedOnWednesday: [] as string[],
      questions: asked.length,
      extra: list.items.filter(({ isExtra }) => isExtra).length,
      kilobytes: JSON.stringify(list).length / 1000,
    };
    weeks.push(facts);
    // Nothing is lost on the way: not what is written down by hand, and not what the plan needs.
    const note = `Kerzen ${week}`;
    await addItem(ctx, list.id, note);
    await expectRight(ctx, `week ${week}`);
    expect((await getActiveList(ctx))!.items.map(({ text }) => text)).toContain(note);

    now(saturday, "10:30");
    await home.shop(until);
    for (let day = 0; day < 7; day++) {
      const date = addDays(saturday, day);
      if (day === 4) {
        now(date, "17:30");
        if (kind === "extended") await changeRange(ctx, { endDate: sunday });
        facts.missedOnWednesday = (await compare(sunday)).missed;
        facts.kilobytes = Math.max(facts.kilobytes, JSON.stringify(await getActiveList(ctx)).length / 1000);
        await home.shop(sunday);
        await expectRight(ctx, `week ${week}, second shop`);
      }
      now(date, "21:30");
      home.eat(date);
      await getWeek(ctx, date);
    }
    if (week % 4 === 3) {
      now(addDays(saturday, 6), "22:00");
      await home.lookAtShelves();
    }
  }

  const overstated = (await getPantry(ctx)).filter(({ tracking, isDoubtful, grams, name }) => tracking === "amount" && !isDoubtful && grams > home.have(name) + 100);
  const perWeek = (count: (week: (typeof weeks)[number]) => number) =>
    Math.round((weeks.reduce((sum, week) => sum + count(week), 0) / WEEKS) * 10) / 10;
  const figures: Figures = {
    missedPerWeek: perWeek(({ missed }) => missed.length),
    missedOnWednesday: perWeek((week) => week.missedOnWednesday.length),
    needlessPerWeek: perWeek(({ needless }) => needless.length),
    questionsPerWeek: perWeek(({ questions }) => questions),
    overstated: overstated.length,
    kilobytes: Math.max(...weeks.map(({ kilobytes }) => kilobytes)),
  };
  const names = (of: "missed" | "missedOnWednesday" | "needless") => most(weeks.flatMap((week) => week[of]));
  console.log(kind, figures, "missed:", names("missed"), "on Wednesday:", names("missedOnWednesday"), "needless:", names("needless"));
  for (const [name, limit] of Object.entries(PROMISES[kind])) expect(figures[name as keyof Figures], name).toBeLessThanOrEqual(limit);
  expect(perWeek(({ extra }) => extra)).toBe(0);
}, 1_800_000);

/** The names that come most often, such as "Reis 12, Butter 9". */
function most(names: string[]): string {
  const counts = [...Map.groupBy(names, (name) => name)].map(([name, all]) => [name, all.length] as const);
  return counts.sort((a, b) => b[1] - a[1]).slice(0, 8).map((one) => one.join(" ")).join(", ");
}
