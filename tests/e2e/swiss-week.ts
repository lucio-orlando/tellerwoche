import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { addDays } from "@/domain/dates";
import type { Slot } from "@/domain/meal";
import type { MemberCtx } from "@/server/ctx";
import { saveMeal } from "@/server/plan";
import { createRecipe, type NewLine } from "@/server/recipes";
import { db } from "./db";
import { DISHES, drawDish } from "./dishes";

// A household as it could be: recipes with real foods, and a week with them.

type Dish = { title: string; servings: number | null; picture?: keyof typeof DISHES; grams: Record<string, number>; unread?: string[] };

const COOKBOOK = {
  magronen: {
    title: "Älplermagronen mit Apfelmus", servings: 4, picture: "pasta",
    grams: { Teigwaren: 320, Kartoffel: 300, Greyerzer: 160, "Rahm, Durchschnitt": 150, Zwiebel: 200, "Apfelmus, ungezuckert (Konserve)": 400 },
  },
  curry: {
    title: "Pouletcurry mit Kokosmilch", servings: 4, picture: "curry",
    grams: { Pouletbrust: 600, Reis: 300, Kokosmilch: 400, "Peperoni, rot": 300, Zwiebel: 120, Rapsöl: 15 },
  },
  dal: {
    title: "Rote-Linsen-Dal mit Spinat", servings: 4, picture: "dal",
    grams: { "Rote Linsen": 320, Spinat: 300, Pelati: 400, Kokosmilch: 200, Zwiebel: 150, Reis: 240 },
  },
  waehe: {
    title: "Lauchwähe mit Greyerzer", servings: 4, picture: "tart",
    grams: { Lauch: 600, "Kuchenteig, Vollkorn (mit Butter), ungebacken": 270, Greyerzer: 150, "Rahm, Durchschnitt": 180 },
    unread: ["2 Eier von Nachbars Hühnern"],
  },
  muesli: {
    title: "Birchermüesli mit Beeren", servings: 2, picture: "oats",
    grams: { Haferflocken: 100, "Joghurt Bifidus, nature": 300, Apfel: 200, Heidelbeere: 100, Haselnuss: 20 },
  },
  lachs: {
    title: "Lachs aus dem Ofen mit Gemüse", servings: 2, picture: "salmon",
    grams: { "Lachs, Zucht": 300, Broccoli: 300, Süsskartoffel: 400, Olivenöl: 15 },
  },
  stroganoff: {
    title: "Rindsgeschnetzeltes Stroganoff mit Spätzli", servings: 4, picture: "stew",
    grams: { Rindsgeschnetzeltes: 600, "Spätzli, gekocht": 700, Champignon: 300, Sauerrahm: 180, Zwiebel: 120, Butter: 20 },
  },
  ofengemuese: {
    title: "Ofengemüse mit Feta und Kichererbsen", servings: 4, picture: "roast",
    grams: { Karotte: 400, Zucchetti: 400, "Peperoni, rot": 300, "Kichererbsen, gekocht": 480, Feta: 200, Olivenöl: 40 },
  },
  suppe: {
    title: "Kürbissuppe mit Ruchbrot", servings: 4, picture: "soup",
    grams: { Kürbis: 1000, Kartoffel: 300, Zwiebel: 120, "Rahm, Durchschnitt": 100, Ruchbrot: 320 },
  },
  schnitten: { title: "Omas Käseschnitten", servings: null, grams: { Ruchbrot: 300, Greyerzer: 250 } },
} satisfies Record<string, Dish>;

export type RecipeName = keyof typeof COOKBOOK;

/** Adds the recipes, the first one last, and returns their IDs. */
export async function cookbook(ctx: MemberCtx): Promise<Record<RecipeName, string>> {
  const ids: Partial<Record<RecipeName, string>> = {};
  for (const [name, dish] of Object.entries(COOKBOOK) as [RecipeName, Dish][]) {
    const known = Object.entries(dish.grams).map(async ([food, grams]): Promise<NewLine> => {
      const foodId = await foodNamed(food);
      return { ...LINE, originalLine: `${grams} g ${food}`, quantity: { min: grams, max: grams }, unit: "g", foodWord: food, foodId };
    });
    const unread = (dish.unread ?? []).map((originalLine): NewLine => ({ ...LINE, originalLine, status: "unresolved" }));
    const imageId = dish.picture ? await addPicture(ctx, dish.picture) : null;
    const recipe = { title: dish.title, servings: dish.servings, servingsText: null, steps: [], sourceUrl: null, imageId };
    ids[name] = await createRecipe(ctx, recipe, [...(await Promise.all(known)), ...unread]);
  }
  return ids as Record<RecipeName, string>;
}

const LINE = { quantity: null, unit: null, foodWord: null, foodId: null, note: null, status: "ok", uncertain: false } as const;

export async function foodNamed(name: string): Promise<string> {
  const [food] = await db`select id from food where name = ${name} and household_id is null`;
  if (!food) throw new Error(`No food is called ${name}`);
  return food.id;
}

async function addPicture(ctx: MemberCtx, dish: keyof typeof DISHES): Promise<string> {
  const id = randomUUID();
  const folder = join(process.env.DATA_DIR!, "images");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, `${id}.webp`), await drawDish(dish));
  await db`insert into image (id, household_id) values (${id}, ${ctx.householdId})`;
  return id;
}

type Kitchen = {
  ctx: MemberCtx;
  anna: string;
  beat: string;
  mia: string;
  /** Who eats where nothing else is said. */
  everybody?: string[];
};

/** Five days with dishes, leftovers, a food, a note and guests. Friday and one lunch stay open. */
export async function planWeek({ ctx, anna, beat, mia, everybody: all = [anna, beat, mia] }: Kitchen, recipes: Record<RecipeName, string>, monday: string) {
  const on = (weekday: number, slot: Slot) => ({ date: addDays(monday, weekday), slot });
  const cook = (when: { date: string; slot: Slot }, recipe: RecipeName, more: { eaters?: string[]; servingsToCook?: number; guests?: number } = {}) => {
    const { eaters = all, guests = 0 } = more;
    return saveMeal(ctx, { ...when, type: "recipe", recipeId: recipes[recipe], eaters, guests, servingsToCook: more.servingsToCook ?? eaters.length + guests });
  };
  await cook(on(0, "abendessen"), "suppe");
  await cook(on(1, "fruehstueck"), "muesli", { eaters: [anna, mia] });
  const twoLeft = all.length + 2;
  const curry = await cook(on(1, "abendessen"), "curry", { servingsToCook: twoLeft });
  await saveMeal(ctx, { ...on(2, "mittagessen"), type: "leftover", sourceMealId: curry, shares: { [anna]: Math.floor(9_000 / twoLeft), [beat]: Math.floor(11_000 / twoLeft) } });
  await cook(on(2, "abendessen"), "waehe");
  await cook(on(3, "abendessen"), "lachs", { eaters: [anna, beat] });
  await saveMeal(ctx, { ...on(3, "abendessen"), type: "note", text: "Mia isst bei Lena", eaters: [mia] });
  await cook(on(5, "fruehstueck"), "muesli", { eaters: [anna, mia] });
  await saveMeal(ctx, { ...on(5, "snack"), type: "food", foodId: await foodNamed("Banane"), gramsByPerson: { [beat]: 120 } });
  await cook(on(5, "abendessen"), "magronen", { servingsToCook: twoLeft });
  await cook(on(6, "mittagessen"), "stroganoff", { guests: 2, servingsToCook: all.length + 3 });
  await cook(on(6, "abendessen"), "ofengemuese", { eaters: [anna, beat] });
}
