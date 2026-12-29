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

// The invented household in the pictures of the README and the guide: Anna, Beat and their daughter Mia, in a week of
// January. The app shows the foods in English, and the database knows them by their German names.

/** What a line of a recipe means: a food of the Swiss database, and how much of it. Null counts pieces. */
type Line = [food: string, amount: number, unit: Unit | null];
type Dish = { title: string; servings: number; picture: keyof typeof DISHES; lines: Record<string, Line>; steps: string[] };

const COOKBOOK = {
  macaroni: {
    title: "Alpine macaroni with apples", servings: 4, picture: "pasta",
    lines: {
      "300 g macaroni": ["Teigwaren", 300, "g"],
      "400 g potatoes, diced": ["Kartoffel", 400, "g"],
      "2 onions, in rings": ["Zwiebel", 2, null],
      "160 g Gruyère, grated": ["Greyerzer", 160, "g"],
      "2 dl half cream": ["Halbrahm", 2, "dl"],
      "20 g butter": ["Butter", 20, "g"],
      "3 apples": ["Apfel", 3, null],
    },
    steps: [
      "Boil the potatoes in plenty of salted water for 5 minutes. Add the macaroni and cook both until soft.",
      "Meanwhile, fry the onions slowly in the butter until golden brown. This takes about 15 minutes.",
      "Cut the apples into wedges and steam them with a little water, with the lid on, until soft.",
      "Drain the macaroni and potatoes. Stir in the cream and the Gruyère until the cheese pulls threads.",
      "Scatter the onions on top and serve with the apples.",
    ],
  },
  soup: {
    title: "Pumpkin soup with bread", servings: 4, picture: "soup",
    lines: {
      "900 g pumpkin, peeled": ["Kürbis", 900, "g"], "300 g potatoes": ["Kartoffel", 300, "g"], "1 onion": ["Zwiebel", 1, null],
      "1 dl half cream": ["Halbrahm", 1, "dl"], "320 g brown bread": ["Ruchbrot", 320, "g"],
    },
    steps: ["Boil all vegetables until soft and blend them.", "Stir in the cream and serve with the bread."],
  },
  curry: {
    title: "Chicken curry with coconut milk", servings: 4, picture: "curry",
    lines: {
      "600 g chicken breast": ["Pouletbrust", 600, "g"], "300 g rice": ["Reis", 300, "g"], "4 dl coconut milk": ["Kokosmilch", 4, "dl"],
      "2 red peppers": ["Peperoni, rot", 2, null], "1 tbsp curry powder": ["Currypulver", 1, "el"],
    },
    steps: ["Brown the chicken, then fry the peppers and the curry powder with it.", "Add the coconut milk and simmer for 10 minutes. Serve with the rice."],
  },
  dal: {
    title: "Red lentil dal with spinach", servings: 4, picture: "dal",
    lines: {
      "320 g red lentils": ["Rote Linsen", 320, "g"], "300 g spinach": ["Spinat", 300, "g"], "1 tin of tomatoes": ["Pelati", 1, "dose"],
      "2 dl coconut milk": ["Kokosmilch", 2, "dl"], "1 onion": ["Zwiebel", 1, null], "240 g rice": ["Reis", 240, "g"],
    },
    steps: ["Fry the onion and the lentils gently, then add the tomatoes and the coconut milk.", "Simmer for 20 minutes and fold in the spinach at the end."],
  },
  tart: {
    title: "Leek tart", servings: 4, picture: "tart",
    lines: {
      "1 pack of puff pastry": ["Blätterteig, ungebacken", 1, "packung"], "3 leeks": ["Lauch", 3, null], "3 eggs": ["Ei", 3, null],
      "2 dl half cream": ["Halbrahm", 2, "dl"], "120 g Gruyère": ["Greyerzer", 120, "g"],
    },
    steps: ["Cut the leeks into rings, soften them in a pan and spread them on the pastry.", "Pour the mixed eggs, cream and cheese over them and bake for 35 minutes."],
  },
  muesli: {
    title: "Bircher muesli with berries", servings: 2, picture: "oats",
    lines: {
      "100 g rolled oats": ["Haferflocken", 100, "g"], "3 dl milk": ["Milch", 3, "dl"], "1 apple": ["Apfel", 1, null],
      "100 g blueberries": ["Heidelbeere", 100, "g"], "20 g hazelnuts": ["Haselnuss", 20, "g"],
    },
    steps: ["Soak the oats in the milk overnight.", "Grate the apple into them and top with the berries and nuts."],
  },
  stew: {
    title: "Beef stew with potatoes", servings: 4, picture: "stew",
    lines: {
      "700 g stewing beef": ["Rindsvoressen", 700, "g"], "800 g potatoes": ["Kartoffel", 800, "g"], "4 carrots": ["Karotte", 4, null],
      "2 onions": ["Zwiebel", 2, null], "2 tbsp rapeseed oil": ["Rapsöl", 2, "el"],
    },
    steps: ["Brown the meat in portions.", "Add the vegetables and stew everything with the lid on for 2 hours."],
  },
  roast: {
    title: "Roasted vegetables with feta", servings: 4, picture: "roast",
    lines: {
      "5 carrots": ["Karotte", 5, null], "2 courgettes": ["Zucchetti", 2, null], "2 tins of chickpeas": ["Kichererbsen, gekocht", 2, "dose"],
      "200 g feta": ["Feta", 200, "g"], "3 tbsp olive oil": ["Olivenöl", 3, "el"],
    },
    steps: ["Cut the vegetables, mix them with the oil and roast them for 30 minutes.", "Add the chickpeas and the feta for the last 10 minutes."],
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

  await cook(0, "abendessen", "soup", { more: 1 });
  await cook(1, "fruehstueck", "muesli", { eaters: [anna, mia] });
  const curry = await cook(1, "abendessen", "curry", { more: 2 });
  await saveMeal(ctx, { ...on(2, "mittagessen"), type: "leftover", sourceMealId: curry, shares: { [anna]: 1800, [beat]: 2200 } });
  await cook(2, "abendessen", "roast");
  await cook(3, "fruehstueck", "muesli", { eaters: [anna, mia] });
  const dinner = await cook(3, "abendessen", "macaroni", { more: 1 });
  await saveMeal(ctx, { ...on(4, "mittagessen"), type: "leftover", sourceMealId: dinner, shares: { [beat]: 2500 } });
  await cook(4, "abendessen", "dal", { eaters: [anna, beat] });
  await saveMeal(ctx, { ...on(4, "abendessen"), type: "note", text: "Mia eats at Lena’s", eaters: [mia] });
  await cook(5, "fruehstueck", "muesli", { eaters: [anna, mia] });
  await cook(5, "abendessen", "stew", { guests: 2 });
  await saveMeal(ctx, { ...on(6, "snack"), type: "food", foodId: await foodNamed("Banane"), gramsByPerson: { [beat]: 120, [mia]: 120 } });
  await cook(6, "mittagessen", "tart", { more: 1 });
  return { recipe: recipes.macaroni, dinner };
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
  await startList(ctx, sunday, ["Baking paper"]);
  // The database has a clock of its own.
  await db`update shopping_list set created_at = ${now}`;
  for (const name of ["Lauch", "Spinat", "Rindsvoressen"]) await tick(ctx, name);
}
