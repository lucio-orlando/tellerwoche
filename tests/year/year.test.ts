import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { addDays, mondayOf, timeInZurich, todayInZurich } from "@/domain/dates";
import { getPantry } from "@/server/pantry";
import { getWeek } from "@/server/plan";
import { getQuickCheck } from "@/server/quick-check";
import { changeRange, createList, getActiveList } from "@/server/shopping";
import { startDatabase } from "../integration/auth-helpers";
import { addItem, expectRight } from "../integration/list-helpers";
import { moveIn, now } from "./household";

/**
 * A household plans on Saturday, answers the quick check, makes a list and shops, shops again on Wednesday, and
 * eats every day. After 52 weeks, this has to be true. The figures leave room for chance: the order of some
 * things follows random IDs. `npm run test:year` prints them, to compare them before and after a change of the
 * rules for the stock or the list.
 */
const PROMISES = {
  /** Foods that the plan needs, that are truly short at home, and that the new list says nothing about. */
  missedPerWeek: 1,
  /** Foods on the new list of which there is truly enough at home. */
  needlessPerWeek: 7,
  questionsPerWeek: 17,
  /** Foods of which the stock is sure at the end of the year that there are over 100 g more than there are. */
  overstated: 4,
  /** What a phone loads whenever it asks for the list, in the last week as in the first. */
  kilobytes: 25,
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

/** A household that makes a new list every week, and one that would rather extend the one it has. */
test.each(["new", "extended"] as const)("a year with a list that is %s every week", async (kind) => {
  const lastSaturday = addDays(mondayOf(todayInZurich()), -2);
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(addDays(lastSaturday, -7 * WEEKS), "08:00") });
  const first = todayInZurich();
  const home = await moveIn(SEED);
  const { ctx } = home;
  const weeks: { missed: string[]; needless: string[]; questions: number; extra: number; kilobytes: number }[] = [];

  for (let week = 0; week < WEEKS; week++) {
    const saturday = addDays(first, 7 * week);
    const sunday = addDays(saturday, 8);
    now(saturday, "09:00");
    await home.planWeek(addDays(saturday, 2));

    const active = await getActiveList(ctx);
    let questions = 0;
    if (kind === "extended" && active && sunday <= active.latestEnd) await changeRange(ctx, { endDate: sunday });
    else {
      if (kind === "new") {
        const asked = await getQuickCheck(ctx, { endDate: sunday });
        for (const question of asked) await home.answer(question, sunday);
        questions = asked.length;
      }
      await createList(ctx, { endDate: sunday, carryOver: true, replaces: active?.id ?? null });
    }

    const list = (await getActiveList(ctx))!;
    const listed = new Set(list.items.filter(({ state }) => state === "needed").map(({ foodId }) => foodId));
    const needs = home.needs(sunday);
    weeks.push({
      missed: needs.filter(({ food, grams, there }) => there < grams * 0.9 && !listed.has(food.id)).map(({ food }) => food.name),
      needless: needs.filter(({ food, grams, there }) => there >= grams * 0.9 && listed.has(food.id)).map(({ food }) => food.name),
      questions,
      extra: list.items.filter(({ isExtra }) => isExtra).length,
      kilobytes: JSON.stringify(list).length / 1000,
    });
    // Nothing is lost on the way: not what is written down by hand, and not what the plan needs.
    const note = `Kerzen ${week}`;
    await addItem(ctx, list.id, note);
    await expectRight(ctx, `week ${week}`);
    expect((await getActiveList(ctx))!.items.map(({ text }) => text)).toContain(note);

    now(saturday, "10:30");
    await home.shop(sunday);
    for (let day = 0; day < 7; day++) {
      const date = addDays(saturday, day);
      if (day === 4) {
        now(date, "17:30");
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
  const figures = {
    missedPerWeek: perWeek(({ missed }) => missed.length),
    needlessPerWeek: perWeek(({ needless }) => needless.length),
    questionsPerWeek: perWeek(({ questions }) => questions),
    overstated: overstated.length,
    kilobytes: Math.max(...weeks.map(({ kilobytes }) => kilobytes)),
  };
  console.log(kind, figures, "missed:", most(weeks.flatMap(({ missed }) => missed)), "needless:", most(weeks.flatMap(({ needless }) => needless)));
  if (kind === "new") for (const [name, limit] of Object.entries(PROMISES)) expect(figures[name as keyof typeof PROMISES], name).toBeLessThanOrEqual(limit);
  // Without any answer, more is missed and more is on the list that is there, but it stays a list for one week.
  else expect(figures.missedPerWeek).toBeLessThanOrEqual(2);
  expect(perWeek(({ extra }) => extra)).toBe(0);
}, 1_800_000);

/** The names that come most often, such as "Reis 12, Butter 9". */
function most(names: string[]): string {
  const counts = [...Map.groupBy(names, (name) => name)].map(([name, all]) => [name, all.length] as const);
  return counts.sort((a, b) => b[1] - a[1]).slice(0, 8).map((one) => one.join(" ")).join(", ");
}
