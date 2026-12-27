import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import type { Extras } from "@/domain/strengths";
import type { MemberCtx } from "@/server/ctx";
import { createFood } from "@/server/foods";
import { placesOf, rankRecipes } from "@/server/ranking";
import { archiveRecipe, createRecipe, type NewRecipe } from "@/server/recipes";
import { startDatabase } from "./auth-helpers";
import { line, newHousehold } from "./plan-helpers";

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await db.delete(household);
  home = await newHousehold("Anna");
});

/** A dish of 500 g and 500 kcal, with so much protein in 100 g. */
async function dish(title: string, protein: number, more: { extras?: Extras; recipe?: Partial<NewRecipe>; isOpen?: boolean } = {}) {
  const { extras = { fibre: 1, saturatedFat: 1 }, recipe, isOpen } = more;
  const foodId = await createFood(home, { name: `${title} an sich`, section: "sonstiges", per100g: { kcal: 100, protein, fat: 2, carbs: 1 }, extras });
  const lines = [line("500 g", { foodId, quantity: { min: 500, max: 500 }, unit: "g" }), ...(isOpen ? [line("1 Prise Unbekanntes", { status: "unresolved" })] : [])];
  return createRecipe(home, { title, servings: 1, servingsText: null, steps: [], sourceUrl: null, imageId: null, ...recipe }, lines);
}
const show = async (category: Parameters<typeof rankRecipes>[1]) => {
  const { places, leftOut } = await rankRecipes(home, category);
  return { places: places.map(({ place, item, value }) => `${place} ${item.title} ${value}`), leftOut: leftOut.map(({ title }) => title) };
};

test("all recipes on offer have a place, and those without a value are named", async () => {
  await dish("Pasta", 3.75);
  await dish("Salat", 9);
  await dish("Dal", 9);
  await dish("Risotto", 20, { isOpen: true });
  await dish("Kuchen", 20, { recipe: { servings: null } });
  await dish("Brot", 5, { extras: { fibre: null, saturatedFat: 1 } });
  await archiveRecipe(home, await dish("Archiviert", 25));
  expect(await show("protein")).toEqual({
    // The newest first among equals, as in the list of all.
    places: ["1 Dal 36", "1 Salat 36", "3 Brot 20", "4 Pasta 15"],
    leftOut: ["Kuchen", "Risotto"],
  });
  expect((await show("fibre")).leftOut).toEqual(["Brot", "Kuchen", "Risotto"]);
});

test("a recipe knows its places among all of them", async () => {
  const salad = await dish("Salat", 9, { extras: { fibre: null, saturatedFat: 0.5 } });
  await dish("Pasta", 3.75);
  await dish("Dal", 10);
  const { protein, fibre, saturatedFat, produce } = await placesOf(home, salad);
  expect(protein).toEqual({ place: 2, count: 3 });
  expect(fibre).toBeNull();
  expect(saturatedFat).toEqual({ place: 1, count: 3 });
  // Nobody has any vegetables, so they all share the first place, which is none.
  expect(produce).toBeNull();
});

test("a recipe has no place alone, nor once it is archived", async () => {
  const only = await dish("Salat", 9);
  expect(await placesOf(home, only)).toEqual({ protein: null, fibre: null, produce: null, saturatedFat: null, kcal: null });
  await dish("Pasta", 3.75);
  expect((await placesOf(home, only)).protein).toEqual({ place: 1, count: 2 });
  await archiveRecipe(home, only);
  expect((await placesOf(home, only)).protein).toBeNull();
});
