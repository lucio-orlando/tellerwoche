import { readFile } from "node:fs/promises";
import { type FoodData, seedFoods } from "@/db/seed-foods";
import { fakeAi } from "@/server/ai/fake";
import type { RecipeAi, SplitLine } from "@/server/ai/provider";
import type { MemberCtx } from "@/server/ctx";
import { importFromText } from "@/server/import/import-recipe";
import { APP_URL, AUTH_SECRET, SETUP_TOKEN } from "./app";
import { db } from "./db";
import { createHousehold } from "./household";

// The functions of the app run in this process too, and want to see complete settings.
Object.assign(process.env, { APP_URL, SETUP_TOKEN, AUTH_SECRET });

/** All foods, as every start of the image adds them. */
export const addFoods = async () => seedFoods(JSON.parse(await readFile("data/foods.json", "utf8")) as FoodData);

/** The household with all foods. */
export async function createKitchen() {
  const people = await createHousehold();
  await addFoods();
  const [row] = await db`select household_id, user_id from person where id = ${people.anna}`;
  const ctx: MemberCtx = {
    userId: row!.user_id, personId: people.anna, sessionId: people.anna, householdId: row!.household_id, role: "admin", locale: null,
  };
  return { ...people, ctx };
}

type Parts = Omit<SplitLine, "index">;
const parts = (min: number | null, unit: Parts["unit"], foodName: string | null, more: Partial<Parts> = {}): Parts => ({
  quantity: min === null ? null : { min, max: min }, unit, foodName, note: null, kind: "food", ...more,
});

/** As the AI would have read it: some lines certain, some only suggested, some open. */
export const LEEK_PIE = {
  title: "Lauchwähe",
  servings: 4,
  lines: {
    "500 g Lauch, in Ringen": parts(500, "g", "Lauch"),
    "300 g Hackfleisch": parts(300, "g", "Hackfleisch"),
    "2 dl Rahm": parts(2, "dl", "Rahm"),
    "1 Packung Petersilie": parts(1, "packung", "Petersilie"),
    "2 EL Zauberpulver": parts(2, "el", "Zauberpulver"),
    Salz: parts(null, null, "Salz", { kind: "to_taste" }),
    Backpapier: parts(null, null, null, { kind: "not_food" }),
  },
  steps: ["Den Lauch in Ringe schneiden und im Rahm weich dünsten.", "Auf dem Teig verteilen.", "Bei 200 Grad 35 Minuten backen."],
};

/** Imports a recipe from this process, with a stand-in for the AI that the app itself cannot have. */
export async function importRecipe(
  ctx: MemberCtx,
  { title, servings, lines, steps }: { title: string; servings: number | null; lines: Record<string, Parts>; steps: string[] },
  link = "https://www.kueche.example/lauchwaehe",
): Promise<string> {
  const recipe = { title, servings, ingredientLines: Object.keys(lines), steps, imageUrl: null };
  const ai: RecipeAi = fakeAi({ recipe, lines });
  const fetch = () => Promise.reject(new Error("Nothing to fetch"));
  const text = [title, servings && `Zutaten für ${servings} Personen`, ...recipe.ingredientLines, "Zubereitung", ...steps].join("\n");
  const result = await importFromText(ctx, text, { link, tools: { fetch, ai } });
  if (!("recipeId" in result)) throw new Error(result.failed);
  return result.recipeId;
}
