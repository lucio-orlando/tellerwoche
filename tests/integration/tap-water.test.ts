import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household } from "@/db/schema/people";
import { addDays } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { createFood, updateFoodPrefs } from "@/server/foods";
import { saveMeal } from "@/server/plan";
import { getQuickCheck } from "@/server/quick-check";
import { getRecipe } from "@/server/recipes";
import { recordChange, setTracking } from "@/server/stock";
import { suggestFor } from "@/server/suggestions";
import { startDatabase } from "./auth-helpers";
import { activeList, addItem, newList, readList } from "./list-helpers";
import { grams, line, mark, newDish, newHousehold, plan } from "./plan-helpers";
import { clock, gramsOf, ledgerOf } from "./stock-helpers";

// A Wednesday
const TODAY = "2026-12-30";
const TOMORROW = addDays(TODAY, 1);
const SUNDAY = addDays(TODAY, 4);

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let water: string;
let rice: string;

beforeAll(async () => {
  database = await startDatabase();
  const nothing = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  const [added] = await db.insert(food).values({ sourceId: 47, name: "Wasser", section: "getraenke", tracking: "simple", isTapWater: true, ...nothing }).returning();
  water = added!.id;
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock(TODAY, "11:00");
  await db.delete(household);
  home = await newHousehold("Anna");
  rice = await createFood(home, { name: "Reis", section: "vorrat", per100g: { kcal: 350, protein: 7, fat: 1, carbs: 78 } });
  return () => void vi.useRealTimers();
});

const riceInWater = () => newDish(home, [grams(100, rice), grams(500, water), line("etwas Wasser", { foodId: water, status: "to_taste" })], { servings: 1 });
const cookIt = async (date = TOMORROW) => plan(home, { date, recipeId: await riceInWater(), eaters: [home.personId] });
const asked = async () => (await getQuickCheck(home, { endDate: SUNDAY })).map(({ name }) => name);

test("nobody has to buy tap water or to look whether there is any", async () => {
  await cookIt();
  await saveMeal(home, { type: "food", date: TOMORROW, slot: "abendessen", foodId: water, gramsByPerson: { [home.personId]: 300 } });
  expect(await asked()).toEqual(["Reis"]);
  await newList(home, SUNDAY);
  expect(await readList(home)).toEqual(["Reis 100"]);
  // Not even if somebody has once said that it is gone, or counts it.
  await recordChange(home, { reason: "check", foodId: water, state: "out" });
  expect(await readList(home)).toEqual(["Reis 100"]);
  await setTracking(home, water, "amount");
  expect(await asked()).toEqual(["Reis"]);
  expect(await readList(home)).toEqual(["Reis 100"]);
});

test("a list from before knows it after an update", async () => {
  await db.update(food).set({ isTapWater: false }).where(eq(food.id, water));
  try {
    await cookIt();
    await newList(home, SUNDAY);
    expect(await readList(home)).toEqual(["Reis 100", "Wasser"]);
  } finally {
    await db.update(food).set({ isTapWater: true }).where(eq(food.id, water));
  }
  clock(TODAY, "11:02");
  expect(await readList(home)).toEqual(["Reis 100"]);
});

test("cooking takes nothing from a stock of it", async () => {
  await setTracking(home, water, "amount");
  await recordChange(home, { reason: "bought", foodId: water, grams: 1500 });
  await recordChange(home, { reason: "check", foodId: rice, grams: 300 });
  const meal = await cookIt(TODAY);
  await mark(home, meal, "cooked");
  expect(await gramsOf(home, water)).toBe(1500);
  expect(await gramsOf(home, rice)).toBe(200);
  expect((await ledgerOf(home)).filter(({ foodId, reason }) => foodId === water && reason === "cooked")).toEqual([]);
});

test("it is never what a recipe lacks, and the recipe still says it", async () => {
  const recipe = await riceInWater();
  await recordChange(home, { reason: "check", foodId: rice, grams: 300 });
  await recordChange(home, { reason: "check", foodId: water, state: "out" });
  const [suggested] = await suggestFor(home, { date: TOMORROW, slot: "abendessen" });
  expect(suggested?.reasons).toEqual([{ kind: "atHome", atHome: expect.objectContaining({ missing: [], unclear: 0 }) }]);
  const { ingredients, total } = await getRecipe(home, recipe);
  expect(ingredients.map(({ originalLine }) => originalLine)).toEqual(["100 g", "500 g", "etwas Wasser"]);
  expect(total).toEqual({ macros: { kcal: 350, protein: 7, fat: 1, carbs: 78 }, missing: 0 });
});

test("whoever wants it on the list says so", async () => {
  await updateFoodPrefs(home, water, { regular: true });
  await recordChange(home, { reason: "check", foodId: water, state: "out" });
  await newList(home, SUNDAY);
  await addItem(home, (await activeList(home))!.id, "Mineralwasser");
  expect(await readList(home)).toEqual(["Wasser", "Mineralwasser"]);
});
