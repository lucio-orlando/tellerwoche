import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import foods from "../../data/foods.json";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household } from "@/db/schema/people";
import { type FoodData, seedFoods } from "@/db/seed-foods";
import { readLine } from "@/domain/ingredient-line";
import type { Quantity } from "@/domain/units";
import type { SplitLine } from "@/server/ai/provider";
import type { MemberCtx } from "@/server/ctx";
import { createFood, savePortion } from "@/server/foods";
import { writeRecipe } from "@/server/import/import-recipe";
import { getRecipe, type IngredientView, saveIngredient } from "@/server/recipes";
import { fakeAi } from "../fake-ai";
import { startDatabase } from "./auth-helpers";
import { COOKS_TABLE, KNOWN_TABLE, type Reading } from "./cooks-table";

const NOBODY = "00000000-0000-4000-8000-000000000000";
let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;

beforeAll(async () => {
  database = await startDatabase();
  await seedFoods(foods as FoodData);
});
afterAll(() => database.stop());
beforeEach(async () => {
  await db.delete(household);
  const [added] = await db.insert(household).values({ name: "Zuhause" }).returning();
  home = { userId: NOBODY, personId: NOBODY, sessionId: NOBODY, role: "member", locale: null, language: "de-CH", householdId: added!.id };
});

const toQuantity = (amount: Reading[0]): Quantity => {
  const [min, max = min] = [amount].flat();
  return min == null ? null : { min, max: max! };
};
const partsOf = ([amount, unit, foodName, note = null, kind = "food"]: Reading): Omit<SplitLine, "index"> => ({
  quantity: toQuantity(amount), unit, foodName, note, kind,
});

/** The recipe that a household gets for these lines, if the AI answers like this. */
async function read(...lines: [line: string, ai: Reading][]) {
  const ai = fakeAi({ lines: Object.fromEntries(lines.map(([line, reading]) => [line, partsOf(reading)])) });
  const input = { title: "Rezept", servings: 4, ingredientLines: lines.map(([line]) => line), steps: [] };
  const result = await writeRecipe(home, input, { fetch: () => Promise.reject(new Error("No page here")), ai });
  if (!("recipeId" in result)) throw new Error(JSON.stringify(result));
  return getRecipe(home, result.recipeId);
}
const readOne = async (line: string, ai: Reading) => (await read([line, ai])).ingredients[0]!;

function stored({ status, quantity, unit, foodName }: IngredientView): string {
  if (status === "ignored" || status === "unresolved") return status;
  if (status === "to_taste") return `to taste: ${foodName}`;
  const amount = quantity && [...new Set([quantity.min, quantity.max])].join("-");
  return [amount, unit !== "stueck" || foodName === "Butter" ? unit : null, foodName].filter((part) => part !== null).join(" ");
}

const idOf = async (name: string) =>
  (await db.select({ id: food.id }).from(food).where(and(eq(food.name, name), isNull(food.householdId))))[0]!.id;

test.each(COOKS_TABLE)("%j, read as %j, is %j: %s", async (line, ai, expected, answer) => {
  const found = await readOne(line, ai);
  expect([stored(found), found.uncertain ? "ask" : "sure"]).toEqual([expected, answer]);
});

describe("what a household has answered", () => {
  type Answer = Partial<{ food: string; amount: number; unit: IngredientView["unit"]; status: IngredientView["status"]; grams: number }>;
  /** Reads a line in a recipe of its own and answers it, by default by accepting the suggestion. */
  async function answered(line: string, ai: Reading, { food: name, amount, status = "ok", ...change }: Answer = {}) {
    const recipe = await read([line, ai]);
    const found = recipe.ingredients[0]!;
    await saveIngredient(home, recipe.id, {
      ...found, ...change, status,
      grams: change.grams ?? null,
      foodId: name ? await idOf(name) : found.foodId,
      quantity: amount === undefined ? found.quantity : toQuantity(amount),
    });
  }
  const next = async (line: string, ai: Reading) => {
    const found = await readOne(line, ai);
    return `${stored(found)}, ${found.uncertain ? "ask" : "sure"}`;
  };

  test.each(KNOWN_TABLE)("after %j is %j, %j, read as %j, is %j: %s", async (known, name, line, ai, expected, answer) => {
    const [, , foodName] = ai;
    const { quantity, unit } = readLine(known);
    await answered(known, [quantity && quantity.min, unit, foodName], { food: name });
    expect(await next(line, ai)).toBe(`${expected}, ${answer}`);
  });

  test("a food of its own that is as dry as rice stays a question when it is cold", async () => {
    const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
    await createFood(home, { name: "Hausreis", section: "vorrat", per100g });
    expect(await next("200 g Hausreis", [200, "g", "Hausreis"])).toBe("200 g Hausreis, sure");
    expect(await next("200 g Hausreis, kalt", [200, "g", "Hausreis"])).toBe("200 g Hausreis, ask");
  });

  test("the cooked food of a cold line says nothing about the dry one", async () => {
    const rice = (grams: number): Reading => [grams, "g", "Reis"];
    await answered("400 g Reis, kalt", rice(400));
    await answered("300 g rice, at room temperature", rice(300));
    await answered("200 g Polenta, in Scheiben", [200, "g", "Polenta"]);
    expect(await next("300 g Reis", rice(300))).toBe("300 g Reis, sure");
    expect(await next("300 g rice", rice(300))).toBe("300 g Reis, sure");
    expect(await next("300 g Polenta", [300, "g", "Polenta"])).toBe("300 g Polenta, sure");
    expect(await next("200 g kalter Reis", rice(200))).toBe("200 g Reis, gekocht, sure");
    expect(await next("500 g Polenta, geschnitten", [500, "g", "Polenta"])).toBe("500 g Maisgriess, gekocht, sure");
  });

  test("a food of a cold line is remembered as usual if it is not a cooked one", async () => {
    await answered("200 ml cream, cold", [200, "ml", "Rahm"]);
    expect(await next("300 ml cream", [300, "ml", "Rahm"])).toBe("300 ml Vollrahm, sure");
  });

  test("the last answer for a cold line counts, whether the food is cooked or not", async () => {
    const rice: Reading = [200, "g", "Reis"];
    await answered("200 g Reis, kalt", rice);
    await answered("200 g Reis, kalt", rice, { food: "Reis" });
    expect(await next("200 g Reis, kalt", rice)).toBe("200 g Reis, sure");
    await answered("200 g Reis, kalt", rice, { food: "Reis, gekocht" });
    expect(await next("200 g Reis, kalt", rice)).toBe("200 g Reis, gekocht, sure");
    await answered("200 g Reis, kalt", rice, { food: "Ei" });
    expect(await next("200 g Reis, kalt", rice)).toBe("200 g Ei, sure");
  });

  test("a changed amount was a wish for one recipe", async () => {
    await answered("4 EL Olivenöl", [4, "el", "Olivenöl"], { amount: 2 });
    await answered("200 g Butter", [200, "g", "Butter"], { amount: 100 });
    expect(await next("4 EL Olivenöl", [4, "el", "Olivenöl"])).toBe("4 el Olivenöl, sure");
    expect(await next("200 g Butter", [200, "g", "Butter"])).toBe("200 g Butter, sure");
  });

  test("the weight of one pack is not that of another", async () => {
    await answered("1 Packung Mehl (1 kg)", [1, "packung", "Mehl"], { amount: 1, unit: "packung", grams: 1000 });
    expect(await next("1 Packung Mehl (500 g)", [1, "packung", "Mehl"])).toBe("500 g Mehl, sure");
    expect(await next("1 Packung Mehl (1 kg)", [1, "packung", "Mehl"])).toBe("1 kg Mehl, sure");
  });

  test("not to count something with an amount is no rule for other recipes", async () => {
    await answered("2 dl Rahm", [2, "dl", "Rahm"], { status: "ignored" });
    await answered("30 g Butter", [30, "g", "Butter"], { status: "to_taste" });
    expect(await next("2 dl Rahm", [2, "dl", "Rahm"])).toBe("2 dl Vollrahm, sure");
    expect(await next("30 g Butter", [30, "g", "Butter"])).toBe("30 g Butter, sure");
  });

  test("without an amount, the same line keeps its answer until somebody changes it", async () => {
    const butter: Reading = [null, null, "Butter", null, "to_taste"];
    await answered("Butter für die Form", butter, { status: "to_taste" });
    await answered("Deko nach Wahl", [null, null, null, null, "not_food"], { status: "ignored" });
    expect(await next("Butter für die Form", [null, null, null])).toBe("to taste: Butter, sure");
    expect(await next("Deko nach Wahl", [null, null, null])).toBe("ignored, sure");
    expect(await next("Butter zum Bestreichen", butter)).toBe("to taste: Butter, ask");
    await answered("Butter für die Form", butter, { amount: 10, unit: "g" });
    expect(await next("Butter für die Form", butter)).toBe("to taste: Butter, ask");
  });

  test("a corrected food is remembered for the name in the line, not for what the AI called it", async () => {
    await answered("400 g Butternuss", [400, "g", "Butter"], { food: "Kürbis" });
    expect(await next("250 g Butter", [250, "g", "Butter"])).toBe("250 g Butter, sure");
    expect(await next("1 kg Butternuss, gewürfelt", [1, "kg", "Butter"])).toBe("1 kg Kürbis, sure");
  });

  test("the last answer counts everywhere", async () => {
    const mince = (grams: number): Reading => [grams, "g", "Hackfleisch"];
    await answered("300 g Hackfleisch", mince(300));
    expect(await next("800 g Hackfleisch", mince(800))).toBe("800 g Rindshackfleisch, sure");
    await answered("500 g Hackfleisch", mince(500), { food: "Linsen" });
    expect(await next("300 g Hackfleisch", mince(300))).toBe("300 g Linsen, sure");
  });

  test("a confirmed food is still only suggested where the line calls it differently", async () => {
    await answered("1 dl Rahm", [1, "dl", "Rahm"]);
    await answered("1 Rande", [1, null, "Rande"]);
    expect(await next("2 dl Soja Cuisine", [2, "dl", "Rahm"])).toBe("2 dl Vollrahm, ask");
    expect(await next("2 beetroots", [2, null, "Rande"])).toBe("2 Rande, ask");
  });

  test("a word in another language is certain once it is confirmed itself", async () => {
    await answered("2 beetroots, peeled", [2, null, "Rande"]);
    expect(await next("4 large beetroots", [4, "stueck", "Rande"])).toBe("4 Rande, sure");
    expect(await next("4 remolachas", [4, null, "Rande"])).toBe("4 Rande, ask");
  });

  test("what comes from a can is remembered apart from the same word without one", async () => {
    const [canned, dry]: [Reading, Reading] = [[1, "dose", "Linsen"], [250, "g", "Linsen"]];
    await answered("1 Dose Linsen (400 g)", canned);
    expect(await next("250 g Linsen", dry)).toBe("250 g Linsen, sure");
    expect(await next("1 Büchse Linsen", canned)).toBe("1 dose Linsen, gekocht, sure");
    expect(await next("250 g Linsen aus der Dose", dry)).toBe("250 g Linsen, gekocht, ask");
    expect(await next("250 g Linsen aus der Dose (Abtropfgewicht)", dry)).toBe("250 g Linsen, gekocht, sure");
    await answered("250 g Linsen", dry, { food: "Rote Linsen" });
    expect(await next("250 g Linsen", dry)).toBe("250 g Rote Linsen, sure");
    expect(await next("1 Glas Linsen (Abtropfgewicht 250 g)", canned)).toBe("250 g Linsen, gekocht, sure");
  });

  test("the weight on a can stays a question, even if the food is known", async () => {
    const chickpeas: Reading = [1, "dose", "Kichererbsen"];
    await answered("1 Dose Kichererbsen (400 g)", chickpeas);
    expect(await next("1 Dose Kichererbsen (400 g)", chickpeas)).toBe("250 g Kichererbsen, gekocht, ask");
    expect(await next("1 Dose Kichererbsen (240 g)", chickpeas)).toBe("240 g Kichererbsen, gekocht, ask");
    expect(await next("2 Dosen Kichererbsen", [2, "dose", "Kichererbsen"])).toBe("2 dose Kichererbsen, gekocht, sure");
  });

  test("a small can of drained goods stays a question, even if the food is known", async () => {
    const [chickpeas, tuna]: [Reading, Reading] = [[1, "dose", "Kichererbsen"], [1, "dose", "Thon"]];
    await answered("1 Dose Kichererbsen (400 g)", chickpeas);
    await answered("1 can chickpeas", chickpeas);
    await answered("1 Dose Thon", tuna);
    expect(await next("215g can chickpeas, drained", [215, "g", "Kichererbsen"])).toBe("130 g Kichererbsen, gekocht, ask");
    expect(await next("1 kleine Dose Kichererbsen (220 g)", chickpeas)).toBe("130 g Kichererbsen, gekocht, ask");
    expect(await next("1 kleine Dose Kichererbsen (240 g)", chickpeas)).toBe("140 g Kichererbsen, gekocht, ask");
    expect(await next("1 Dose Kichererbsen (125 g)", chickpeas)).toBe("80 g Kichererbsen, gekocht, ask");
    expect(await next("1 Dose Kichererbsen (265 g Abtropfgewicht)", chickpeas)).toBe("265 g Kichererbsen, gekocht, sure");
    expect(await next("1 Dose Thon (120 g)", tuna)).toBe("70 g Thon im Wasser, ask");
    expect(await next("1 Dose Thon (112 g)", tuna)).toBe("112 g Thon im Wasser, ask");
  });

  test("drained without a can stays a weight without liquid", async () => {
    const chickpeas: Reading = [240, "g", "Kichererbsen"];
    await answered("240 g Kichererbsen, abgetropft", chickpeas);
    expect(await next("215 g Kichererbsen, abgetropft", [215, "g", "Kichererbsen"])).toBe("215 g Kichererbsen, gekocht, sure");
  });

  test("a light can of its own does not make a food a drained one", async () => {
    const canOf = async (name: string, grams: number) => savePortion(home, await idOf(name), "dose", grams);
    await canOf("Kokosmilch", 200);
    await canOf("Tomatenpüree", 70);
    await canOf("Kondensmilch, gezuckert", 300);
    await canOf("Champignon (Konserve)", 115);
    expect(await next("1 Dose Kokosmilch (400 g)", [1, "dose", "Kokosmilch"])).toBe("400 g Kokosmilch, sure");
    expect(await next("1 Dose Tomatenpüree (140 g)", [1, "dose", "Tomatenpüree"])).toBe("140 g Tomatenpüree, sure");
    expect(await next("1 Dose gezuckerte Kondensmilch (400 g)", [1, "dose", "Kondensmilch"])).toBe("400 g Kondensmilch, gezuckert, sure");
    // Nobody has said whether this weight is a drained one, so twice as much is no usual size.
    await answered("1 Dose Champignons", [1, "dose", "Champignons"]);
    expect(await next("1 Dose Champignons (230 g)", [1, "dose", "Champignons"])).toBe("230 g Champignon (Konserve), ask");
    expect(await next("1 Dose Champignons (115 g)", [1, "dose", "Champignons"])).toBe("115 g Champignon (Konserve), ask");
    expect(await next("1 Dose Champignons (115 g Abtropfgewicht)", [1, "dose", "Champignons"])).toBe("115 g Champignon (Konserve), sure");
  });

  test("a line says that the weight on the can includes the liquid, until somebody has answered it", async () => {
    const chickpeas: Reading = [1, "dose", "Kichererbsen"];
    const recipe = await read(["1 Dose Kichererbsen (400 g)", chickpeas], ["1 Dose Pelati (2 kg)", [1, "dose", "Pelati"]]);
    expect(recipe.ingredients.map(({ includesLiquid }) => includesLiquid)).toEqual([true, false]);
    await saveIngredient(home, recipe.id, { ...recipe.ingredients[0]!, status: "ok", grams: null });
    expect((await getRecipe(home, recipe.id)).ingredients[0]!.includesLiquid).toBe(false);
  });

  test("a line says nothing about liquid where another amount is suggested", async () => {
    // The food is a guess and the AI read something else, so its amount is the suggestion.
    const recipe = await read(["1 Dose Kichererbsen (400 g)", [2, "packung", "Kichererbsen"]]);
    const [line] = recipe.ingredients;
    expect([stored(line!), line!.includesLiquid]).toEqual(["2 packung Kichererbsen, gekocht", false]);
  });

  test("a second amount stays a question, even if the food is known", async () => {
    await answered("100 g Butter und 200 g Zucker", [100, "g", "Butter"]);
    expect(await next("100 g Butter und 200 g Zucker", [100, "g", "Butter"])).toBe("100 g Butter, ask");
    await answered("2 Dosen Pelati (400 g)", [2, "dose", "Pelati"], { amount: 800, unit: "g" });
    expect(await next("2 Dosen Pelati (400 g)", [2, "dose", "Pelati"])).toBe("2 dose Pelati, ask");
  });
});
