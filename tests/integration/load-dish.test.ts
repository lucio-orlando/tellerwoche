import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { loadDish, loadMealToCook } from "@/app/(cooking)/load-dish";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import type { I18n } from "@/i18n/client";
import { messages } from "@/messages";
import type { MemberCtx } from "@/server/ctx";
import { createFood } from "@/server/foods";
import { saveMeal } from "@/server/plan";
import { createRecipe } from "@/server/recipes";
import { startDatabase } from "./auth-helpers";
import { line, mark, newHousehold, newPerson, plan } from "./plan-helpers";

// A Wednesday.
const TODAY = "2026-12-30";
const de: I18n = { locale: "de-CH", t: messages["de-CH"] };
const one = (amount: number) => ({ min: amount, max: amount });

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let anna: string;
let beat: string;
let recipeId: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T11:00:00Z`) });
  await db.delete(household);
  home = await newHousehold("Anna");
  anna = home.personId;
  beat = await newPerson(home, "Beat", 2345, false);
  const leek = await createFood(home, { name: "Lauch", section: "gemuese_fruechte", per100g: { kcal: 31, protein: 1, fat: 0, carbs: 5 } });
  const certain = { foodId: leek, unit: "g" } as const;
  recipeId = await createRecipe(
    home,
    { title: "Lauchpfanne", servings: 2, steps: ["200 g Lauch dünsten.", "Bei 180 Grad 20 Minuten backen."], servingsText: null, sourceUrl: null, imageId: null },
    [
      line("500 g Lauch, in Ringen", { ...certain, quantity: one(500) }),
      line("300 g Lauch", { ...certain, quantity: one(250) }),
      line("100 g Lauch und 50 g Speck", { ...certain, quantity: one(100), uncertain: true }),
      line("300 g Spinat oder Mangold", { ...certain, quantity: one(300), uncertain: true }),
      line("2 EL Zauberpulver", { status: "unresolved" }),
      line("ca. 2 Zwiebeln", { status: "unresolved" }),
      line("Saft von 1 Zitrone", { status: "unresolved" }),
      line("200 g Mangold", { ...certain, quantity: one(20), uncertain: true }),
      line("Salz", { foodId: leek, status: "to_taste" }),
    ],
  );
  return () => void vi.useRealTimers();
});

test("a dish has its steps and lines, with amounts only where somebody has confirmed them", async () => {
  const dish = await loadDish(home, recipeId);
  expect(dish).toMatchObject({ title: "Lauchpfanne", servings: 2 });
  const textOf = new Map(dish!.lines.map(({ id, text }) => [id, text]));
  expect(dish!.steps.map(({ needs, ...step }) => ({ ...step, needs: needs.map((id) => textOf.get(id)) }))).toEqual([
    // Also what was taken for leek, as the page calls it so.
    { text: "200 g Lauch dünsten.", hasAmounts: true, needs: ["500 g Lauch, in Ringen", "300 g Lauch", "100 g Lauch und 50 g Speck", "200 g Mangold", "Salz"] },
    { text: "Bei 180 Grad 20 Minuten backen.", hasAmounts: false, needs: [] },
  ]);
  expect(dish!.lines.map(({ text, food, amount, isAsWritten, hasAmount }) => ({ text, food, amount, isAsWritten, hasAmount }))).toEqual([
    { text: "500 g Lauch, in Ringen", food: "Lauch", amount: { quantity: one(500), unit: "g", grams: 500 }, isAsWritten: true, hasAmount: true },
    // Corrected by a person.
    { text: "300 g Lauch", food: "Lauch", amount: { quantity: one(250), unit: "g", grams: 250 }, isAsWritten: false, hasAmount: true },
    { text: "100 g Lauch und 50 g Speck", food: "Lauch", amount: null, isAsWritten: false, hasAmount: true },
    // Only the food is not certain, so it keeps the name that it has in the recipe.
    { text: "300 g Spinat oder Mangold", food: "Spinat oder Mangold", amount: { quantity: one(300), unit: "g", grams: null }, isAsWritten: true, hasAmount: true },
    { text: "2 EL Zauberpulver", food: "Zauberpulver", amount: { quantity: one(2), unit: "el", grams: null }, isAsWritten: true, hasAmount: true },
    { text: "ca. 2 Zwiebeln", food: "Zwiebeln", amount: { quantity: one(2), unit: null, grams: null }, isAsWritten: true, hasAmount: true },
    // The amount is not one of juice.
    { text: "Saft von 1 Zitrone", food: null, amount: null, isAsWritten: false, hasAmount: true },
    // It says something else than what was read from it.
    { text: "200 g Mangold", food: "Lauch", amount: null, isAsWritten: false, hasAmount: true },
    { text: "Salz", food: "Lauch", amount: null, isAsWritten: false, hasAmount: false },
  ]);
  // The wording stands below the amount only where it does. Here, the salt was taken for leek.
  expect(dish!.lines.map(({ saysMore }) => saysMore)).toEqual([true, false, true, false, false, true, true, true, true]);
  expect(dish!.lines.find(({ text }) => text === "ca. 2 Zwiebeln")!.pieces).toEqual({ one: null, many: "Zwiebeln" });
});

test("a meal has the portions of the week, in the order of the household", async () => {
  const id = await plan(home, { date: TODAY, recipeId, eaters: [beat, anna], guests: 2, servingsToCook: 5 });
  const { meal, dish } = (await loadMealToCook(home, id, de))!;
  expect(dish.title).toBe("Lauchpfanne");
  expect(meal).toMatchObject({ id, version: 1, status: "planned", servings: 5, guests: 2, date: TODAY, when: "Mittwoch, Abendessen", otherDay: null });
  expect(meal.eaters.map(({ name }) => name)).toEqual(["Anna", "Beat"]);
  const shares = [...meal.eaters.map(({ share }) => share), meal.guestShare, meal.leftoverShare];
  expect(shares.reduce((sum, share) => sum + share, 0)).toBe(10_000);
  expect(meal.leftoverShare).toBe(2000);
});

test("whoever has left is named so, and a cooked meal says that it is cooked", async () => {
  const id = await plan(home, { date: "2026-12-29", recipeId, eaters: [anna, beat] });
  await mark(home, id, "cooked");
  await db.update(person).set({ removedAt: new Date() }).where(eq(person.id, beat));
  const { meal } = (await loadMealToCook(home, id, de))!;
  expect(meal.eaters.map(({ name }) => name)).toEqual(["Anna", "Beat (nicht mehr im Haushalt)"]);
  expect(meal).toMatchObject({ status: "cooked", otherDay: "Dienstag, 29.\u00a0Dezember" });
});

test("a meal of another week has its date, as the name of the day would mislead", async () => {
  const id = await plan(home, { date: "2027-01-06", recipeId, eaters: [anna] });
  const { meal } = (await loadMealToCook(home, id, de))!;
  expect(meal).toMatchObject({ when: "Mittwoch, 6.\u00a0Januar, Abendessen", otherDay: "Mittwoch, 6.\u00a0Januar" });
});

test("after midnight, the dinner of yesterday is still the one of today", async () => {
  const id = await plan(home, { date: TODAY, recipeId, eaters: [anna] });
  const otherDayAt = async (time: string) => {
    vi.setSystemTime(new Date(time));
    return (await loadMealToCook(home, id, de))!.meal.otherDay;
  };
  expect(await otherDayAt("2026-12-31T03:59:00+01:00")).toBeNull();
  expect(await otherDayAt("2026-12-31T04:00:00+01:00")).toBe("Mittwoch, 30.\u00a0Dezember");
  // The day before that one, and the next day, are other days all night.
  expect(await otherDayAt("2027-01-01T01:00:00+01:00")).toBe("Mittwoch, 30.\u00a0Dezember");
  expect(await otherDayAt("2026-12-29T23:00:00+01:00")).toBe("Mittwoch, 30.\u00a0Dezember");
});

test("nothing tells more about a person than their portion", async () => {
  const id = await plan(home, { date: TODAY, recipeId, eaters: [anna, beat] });
  const loaded = await loadMealToCook(home, id, de);
  expect(JSON.stringify(loaded)).not.toMatch(/2345|kcal|goal/i);
});

test("only a dish of one's own household can be cooked", async () => {
  const id = await plan(home, { date: TODAY, recipeId, eaters: [anna] });
  const note = await saveMeal(home, { type: "note", date: TODAY, slot: "snack", text: "Znüni", eaters: [anna] });
  const others = await newHousehold("Zoe");
  expect(await loadMealToCook(others, id, de)).toBeNull();
  expect(await loadDish(others, recipeId)).toBeNull();
  expect(await loadMealToCook(home, note, de)).toBeNull();
  expect(await loadMealToCook(home, "nonsense", de)).toBeNull();
  expect(await loadDish(home, "nonsense")).toBeNull();
});
