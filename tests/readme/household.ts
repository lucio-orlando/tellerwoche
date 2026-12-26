import type { Slot } from "@/domain/meal";
import { addDays } from "@/domain/dates";
import type { Unit } from "@/domain/units";
import type { MemberCtx } from "@/server/ctx";
import { saveMeal } from "@/server/plan";
import { createRecipe, type NewLine } from "@/server/recipes";
import { db } from "../e2e/db";
import type { DISHES } from "../e2e/dishes";
import { fillPantry } from "../e2e/pantry";
import type { createKitchen } from "../e2e/recipes";
import { startList, tick } from "../e2e/shopping";
import { addPicture, foodNamed } from "../e2e/swiss-week";

// The invented household in the pictures of the README: Anna, Beat and their daughter Mia, in a week of January.

/** What a line of a recipe means: a food of the Swiss database, and how much of it. Null counts pieces. */
type Line = [food: string, amount: number, unit: Unit | null];
type Dish = { title: string; servings: number; picture: keyof typeof DISHES; lines: Record<string, Line>; steps: string[] };

const COOKBOOK = {
  magronen: {
    title: "Älplermagronen mit Apfelschnitzen", servings: 4, picture: "pasta",
    lines: {
      "300 g Magronen": ["Teigwaren", 300, "g"],
      "400 g Kartoffeln, in Würfeln": ["Kartoffel", 400, "g"],
      "2 Zwiebeln, in Ringen": ["Zwiebel", 2, null],
      "160 g Greyerzer, gerieben": ["Greyerzer", 160, "g"],
      "2 dl Halbrahm": ["Halbrahm", 2, "dl"],
      "20 g Butter": ["Butter", 20, "g"],
      "3 Äpfel": ["Apfel", 3, null],
    },
    steps: [
      "Die Kartoffeln in viel Salzwasser 5 Minuten kochen. Die Magronen dazugeben und alles zusammen weich kochen.",
      "Unterdessen die Zwiebeln in der Butter langsam goldbraun braten. Das dauert etwa 15 Minuten.",
      "Die Äpfel in Schnitze schneiden und mit wenig Wasser zugedeckt weich dämpfen.",
      "Das Wasser abgiessen. Halbrahm und Greyerzer unter die Magronen ziehen, bis der Käse Fäden zieht.",
      "Mit den Zwiebeln bestreuen und mit den Apfelschnitzen anrichten.",
    ],
  },
  suppe: {
    title: "Kürbissuppe mit Ruchbrot", servings: 4, picture: "soup",
    lines: {
      "900 g Kürbis, gerüstet": ["Kürbis", 900, "g"], "300 g Kartoffeln": ["Kartoffel", 300, "g"], "1 Zwiebel": ["Zwiebel", 1, null],
      "1 dl Halbrahm": ["Halbrahm", 1, "dl"], "320 g Ruchbrot": ["Ruchbrot", 320, "g"],
    },
    steps: ["Alles Gemüse weich kochen und pürieren.", "Mit Rahm verfeinern und mit Brot servieren."],
  },
  curry: {
    title: "Pouletcurry mit Kokosmilch", servings: 4, picture: "curry",
    lines: {
      "600 g Pouletbrust": ["Pouletbrust", 600, "g"], "300 g Reis": ["Reis", 300, "g"], "4 dl Kokosmilch": ["Kokosmilch", 4, "dl"],
      "2 rote Peperoni": ["Peperoni, rot", 2, null], "1 EL Currypulver": ["Currypulver", 1, "el"],
    },
    steps: ["Das Poulet anbraten, Peperoni und Curry mitbraten.", "Mit Kokosmilch ablöschen und 10 Minuten köcheln. Den Reis dazu servieren."],
  },
  dal: {
    title: "Rote-Linsen-Dal mit Spinat", servings: 4, picture: "dal",
    lines: {
      "320 g rote Linsen": ["Rote Linsen", 320, "g"], "300 g Spinat": ["Spinat", 300, "g"], "1 Dose Pelati": ["Pelati", 1, "dose"],
      "2 dl Kokosmilch": ["Kokosmilch", 2, "dl"], "1 Zwiebel": ["Zwiebel", 1, null], "240 g Reis": ["Reis", 240, "g"],
    },
    steps: ["Zwiebel und Linsen andünsten, Pelati und Kokosmilch dazugeben.", "20 Minuten köcheln, am Schluss den Spinat unterheben."],
  },
  waehe: {
    title: "Lauchwähe", servings: 4, picture: "tart",
    lines: {
      "1 Packung Blätterteig": ["Blätterteig, ungebacken", 1, "packung"], "3 Stangen Lauch": ["Lauch", 3, null], "3 Eier": ["Ei", 3, null],
      "2 dl Halbrahm": ["Halbrahm", 2, "dl"], "120 g Greyerzer": ["Greyerzer", 120, "g"],
    },
    steps: ["Den Lauch in Ringen dünsten und auf dem Teig verteilen.", "Den Guss darübergiessen und 35 Minuten backen."],
  },
  muesli: {
    title: "Birchermüesli mit Beeren", servings: 2, picture: "oats",
    lines: {
      "100 g Haferflocken": ["Haferflocken", 100, "g"], "3 dl Milch": ["Milch", 3, "dl"], "1 Apfel": ["Apfel", 1, null],
      "100 g Heidelbeeren": ["Heidelbeere", 100, "g"], "20 g Haselnüsse": ["Haselnuss", 20, "g"],
    },
    steps: ["Die Flocken über Nacht in der Milch einweichen.", "Den Apfel dazureiben, Beeren und Nüsse daraufgeben."],
  },
  ragout: {
    title: "Rindsragout mit Kartoffeln", servings: 4, picture: "stew",
    lines: {
      "700 g Rindsvoressen": ["Rindsvoressen", 700, "g"], "800 g Kartoffeln": ["Kartoffel", 800, "g"], "4 Karotten": ["Karotte", 4, null],
      "2 Zwiebeln": ["Zwiebel", 2, null], "2 EL Rapsöl": ["Rapsöl", 2, "el"],
    },
    steps: ["Das Fleisch portionenweise anbraten.", "Mit dem Gemüse zugedeckt 2 Stunden schmoren."],
  },
  ofengemuese: {
    title: "Ofengemüse mit Feta", servings: 4, picture: "roast",
    lines: {
      "5 Karotten": ["Karotte", 5, null], "2 Zucchetti": ["Zucchetti", 2, null], "2 Dosen Kichererbsen": ["Kichererbsen, gekocht", 2, "dose"],
      "200 g Feta": ["Feta", 200, "g"], "3 EL Olivenöl": ["Olivenöl", 3, "el"],
    },
    steps: ["Das Gemüse in Stücken mit dem Öl mischen und 30 Minuten backen.", "Kichererbsen und Feta die letzten 10 Minuten mitbacken."],
  },
} satisfies Record<string, Dish>;
type RecipeName = keyof typeof COOKBOOK;

async function writeRecipe(ctx: MemberCtx, { title, servings, picture, lines, steps }: Dish): Promise<string> {
  const read = Object.entries(lines).map(async ([originalLine, [food, amount, unit]]): Promise<NewLine> => ({
    originalLine, quantity: { min: amount, max: amount }, unit, foodWord: food, foodId: await foodNamed(food), note: null, status: "ok", uncertain: false,
  }));
  const recipe = { title, servings, servingsText: null, steps, sourceUrl: null, imageId: await addPicture(ctx, picture) };
  return createRecipe(ctx, recipe, await Promise.all(read));
}

type Kitchen = Awaited<ReturnType<typeof createKitchen>>;

/** Plans the week of this Monday. Returns the ID of the recipe and of the dinner that the pictures are about. */
export async function planWeek({ ctx, anna, beat, mia }: Kitchen, monday: string) {
  await db`update person set goal_kcal = 2000, goal_protein = 100, goals_visible = true where id = ${anna}`;
  await db`update person set goal_kcal = 2600, goal_protein = 130, goals_visible = true where id = ${beat}`;
  await db`update person set goal_kcal = 1700, goal_protein = 50, goals_visible = true where id = ${mia}`;
  const recipes = {} as Record<RecipeName, string>;
  for (const [name, dish] of Object.entries(COOKBOOK)) recipes[name as RecipeName] = await writeRecipe(ctx, dish as Dish);

  const all = [anna, beat, mia];
  const on = (weekday: number, slot: Slot) => ({ date: addDays(monday, weekday), slot });
  const cook = (weekday: number, slot: Slot, recipe: RecipeName, { eaters = all, guests = 0, more = 0 } = {}) =>
    saveMeal(ctx, { ...on(weekday, slot), type: "recipe", recipeId: recipes[recipe], eaters, guests, servingsToCook: eaters.length + guests + more });

  await cook(0, "abendessen", "suppe", { more: 1 });
  await cook(1, "fruehstueck", "muesli", { eaters: [anna, mia] });
  const curry = await cook(1, "abendessen", "curry", { more: 2 });
  await saveMeal(ctx, { ...on(2, "mittagessen"), type: "leftover", sourceMealId: curry, shares: { [anna]: 1800, [beat]: 2200 } });
  await cook(2, "abendessen", "ofengemuese");
  await cook(3, "fruehstueck", "muesli", { eaters: [anna, mia] });
  const dinner = await cook(3, "abendessen", "magronen", { more: 1 });
  await saveMeal(ctx, { ...on(4, "mittagessen"), type: "leftover", sourceMealId: dinner, shares: { [beat]: 2500 } });
  await cook(4, "abendessen", "dal", { eaters: [anna, beat] });
  await saveMeal(ctx, { ...on(4, "abendessen"), type: "note", text: "Mia isst bei Lena", eaters: [mia] });
  await cook(5, "fruehstueck", "muesli", { eaters: [anna, mia] });
  await cook(5, "abendessen", "ragout", { guests: 2 });
  await saveMeal(ctx, { ...on(6, "snack"), type: "food", foodId: await foodNamed("Banane"), gramsByPerson: { [beat]: 120, [mia]: 120 } });
  await cook(6, "mittagessen", "waehe", { more: 1 });
  return { recipe: recipes.magronen, dinner };
}

/** What is at home by Thursday, and a list up to Sunday of which a part is in the basket. */
export async function shop({ ctx }: Kitchen, sunday: string, now: Date) {
  await fillPantry(ctx, {
    Zwiebel: { is: 700 }, Kartoffel: { is: 500 }, Karotte: { is: 160 }, Zitrone: { is: "have" }, Apfel: { is: "have" }, Banane: { is: "low" }, Knoblauch: { is: 40 },
    Milch: { is: "have" }, Butter: { is: "have" }, Greyerzer: { is: "have" }, Halbrahm: { is: "low" }, Ei: { is: "low" },
    Ruchbrot: { is: 350 },
    Teigwaren: { is: 250, bought: 500 }, Reis: { is: 600 }, "Rote Linsen": { is: 0 }, Haferflocken: { is: 400 }, Pelati: { is: 800 }, Haselnuss: { is: 150 },
    Olivenöl: { is: "have" }, Rapsöl: { is: "have" }, Currypulver: { is: "have" },
  });
  await startList(ctx, sunday, ["Backpapier"]);
  // The database has a clock of its own.
  await db`update shopping_list set created_at = ${now}`;
  for (const name of ["Lauch", "Spinat", "Rindsvoressen"]) await tick(ctx, name);
}
