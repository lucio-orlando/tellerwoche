import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { dayAsked, loadWeek, loadWeekFor, recipeAsked } from "@/app/(app)/plan/load-week";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import type { I18n } from "@/i18n/client";
import { messages } from "@/messages";
import type { MemberCtx } from "@/server/ctx";
import { createFood } from "@/server/foods";
import { saveMeal } from "@/server/plan";
import { withoutIds } from "../without-ids";
import { startDatabase } from "./auth-helpers";
import { grams, newDish, newHousehold, newPerson, plan } from "./plan-helpers";

// A Wednesday.
const TODAY = "2026-12-30";
const de: I18n = { locale: "de-CH", t: messages["de-CH"] };

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let anna: string;
let dish: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T11:00:00Z`) });
  await db.delete(household);
  home = await newHousehold("Anna");
  anna = home.personId;
  const rice = await createFood(home, { name: "Reis", section: "vorrat", per100g: { kcal: 351, protein: 7, fat: 1, carbs: 78 } });
  dish = await newDish(home, [grams(155, rice, { uncertain: true })], { servings: 1 });
  return () => void vi.useRealTimers();
});

const load = (day: string) => loadWeek(home, day, TODAY, de);

test.each([
  ["2026-12-21", "Letzte Woche", "21.–27. Dezember"],
  ["2027-01-01", "Diese Woche", "28.\u00a0Dezember – 3.\u00a0Januar"],
  ["2027-01-04", "Nächste Woche", "4.–10. Januar"],
  ["2027-01-11", "Woche 2", "11.–17. Januar"],
  ["2026-01-01", "Woche 1", "29.\u00a0Dezember – 4.\u00a0Januar"],
  ["2021-01-03", "Woche 53", "28.\u00a0Dezember – 3.\u00a0Januar"],
])("the week of %s has a name", async (day, title, range) => {
  expect(await load(day)).toMatchObject({ title, range });
});

test("a day has whole numbers, for those who eat, with everything that is doubtful", async () => {
  const beat = await newPerson(home, "Beat", 2000);
  await plan(home, { date: TODAY, recipeId: dish, eaters: [anna] });
  await saveMeal(home, { type: "note", date: TODAY, slot: "snack", text: "Znüni", eaters: [anna] });
  const { people, days } = await load(TODAY);
  expect(people.map(({ id }) => id)).toEqual([anna, beat]);
  expect(days[2]).toMatchObject({ date: TODAY, name: "Mittwoch", long: "30.\u00a0Dezember", number: "30" });
  expect(days[2]!.totals).toEqual([
    { personId: anna, total: { macros: { kcal: 544, protein: 11, fat: 2, carbs: 121 }, missing: 0 }, uncounted: 1, uncertain: 1 },
  ]);
});

test("whoever has left is only there in weeks in which they ate", async () => {
  const mia = await newPerson(home, "Mia");
  await plan(home, { date: "2026-12-22", recipeId: dish, eaters: [anna, mia] });
  await db.update(person).set({ removedAt: new Date() }).where(eq(person.id, mia));
  const names = async (day: string) => (await load(day)).people.map(({ name }) => name);
  expect(await names("2026-12-22")).toEqual(["Anna", "Mia"]);
  expect(await names(TODAY)).toEqual(["Anna"]);
});

test("of hidden goals the browser learns nothing but that they are hidden", async () => {
  const beat = await newPerson(home, "Beat", 2345, false);
  await plan(home, { date: TODAY, recipeId: dish, eaters: [beat] });
  const week = await load(TODAY);
  expect(week.people[1]).toEqual({ id: beat, name: "Beat", isRemoved: false, goals: null });
  expect(week.days[2]!.totals).toEqual([]);
  expect(withoutIds(JSON.stringify(week))).not.toContain("2345");
});

test("an open page gets the same week as text, and can tell by that whether there is news", async () => {
  await newPerson(home, "Beat", 2000);
  await plan(home, { date: TODAY, recipeId: dish, eaters: [anna] });
  const asked = dayAsked({ woche: TODAY });
  const read = async () => JSON.stringify(await loadWeekFor(home, asked, de));
  const before = await loadWeekFor(home, asked, de);
  expect(JSON.parse(await read())).toEqual(before);
  expect(await read()).toBe(JSON.stringify(before));
  await saveMeal(home, { type: "note", date: TODAY, slot: "snack", text: "Znüni", eaters: [anna] });
  expect(await read()).not.toBe(JSON.stringify(before));
  // Whatever else the address holds, it is the current week.
  expect(await loadWeekFor(home, dayAsked({ woche: "x" }), de)).toEqual(await loadWeekFor(home, undefined, de));
});

test("the address can ask for a recipe to plan", () => {
  expect(recipeAsked({ planen: dish })).toBe(dish);
  for (const planen of [undefined, "x", [dish, dish]]) expect(recipeAsked({ planen })).toBeUndefined();
});
