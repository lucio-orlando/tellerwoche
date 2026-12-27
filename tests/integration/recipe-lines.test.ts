import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, test } from "vitest";
import { seedFoods } from "@/db/seed-foods";
import type { Quantity, Unit } from "@/domain/units";
import type { RecipeAi, SplitLine } from "@/server/ai/provider";
import type { MemberCtx } from "@/server/ctx";
import { writeRecipe } from "@/server/import/import-recipe";
import { getRecipe, type IngredientView } from "@/server/recipes";
import { startDatabase } from "./auth-helpers";
import { newHousehold } from "./plan-helpers";
import { EVERYDAY_LINES, TRICKY_LINES } from "./recipe-lines";

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
beforeAll(async () => {
  database = await startDatabase();
  await seedFoods(JSON.parse(await readFile("data/foods.json", "utf8")));
  home = await newHousehold("Anna");
});
afterAll(() => database.stop());

test.each([
  ["everyday lines", EVERYDAY_LINES],
  ["tricky lines", TRICKY_LINES],
])("%s are read as the table says", async (_name, table) => {
  const rows = table.trim().split("\n").map((row) => row.split("|").map((cell) => cell.trim()));
  const read: string[] = [];
  for (const [line, said] of rows) read.push([line, said, ...(await resultOf(line!, said!))].join(" | "));
  expect(read).toEqual(rows.map((row) => row.join(" | ")));
}, 120_000);

/** Each line gets a recipe of its own, whose energy is that of the line. */
async function resultOf(line: string, said: string): Promise<string[]> {
  const written = await writeRecipe(home, { title: "Probe", servings: 1, ingredientLines: [line], steps: [] }, { fetch: neverAsked, ai: saying(said) });
  if (!("recipeId" in written)) throw new Error(`Not written: ${line}`);
  const { ingredients, total } = await getRecipe(home, written.recipeId);
  const [stored] = ingredients;
  const { quantity, unit, foodName, grams } = stored!;
  const amount = quantity === null ? "-" : [...new Set([quantity.min, quantity.max])].join("~");
  return [`${amount} ${unit ?? "-"} ${foodName ?? "-"}`, `${grams === null ? "-" : Math.round(grams * 100) / 100}`, `${Math.round(total.macros.kcal)}`, verdictOn(stored!)];
}

function verdictOn({ foodName, uncertain, isMissing }: IngredientView): string {
  if (foodName === null) return "open";
  return uncertain ? "asks" : isMissing ? "no weight" : "sure";
}

const neverAsked = () => Promise.reject(new Error("No page is read here"));

/** Answers with what the table says, such as "1~1.5 kg Poulet" or "- - Salz (to_taste)". */
function saying(said: string): RecipeAi {
  const [, amount, unit, foodName, kind = "food"] = /^(\S+) (\S+) (.+?)(?: \((to_taste)\))?$/.exec(said)!;
  const [min, max = min] = amount!.split("~").map(Number);
  const quantity: Quantity | null = amount === "-" ? null : { min: min!, max: max! };
  const parts = { quantity, unit: unit === "-" ? null : (unit as Unit), foodName: foodName!, note: null, kind: kind as SplitLine["kind"] };
  return {
    readRecipe: neverAsked,
    translate: neverAsked,
    splitLines: async (lines) => lines.map(({ index }) => ({ index, ...parts })),
  };
}
