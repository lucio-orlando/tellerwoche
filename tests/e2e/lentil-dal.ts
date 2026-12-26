import type { Page } from "@playwright/test";
import type { Unit } from "@/domain/units";
import type { MemberCtx } from "@/server/ctx";
import { saveMeal } from "@/server/plan";
import { createRecipe, type NewLine } from "@/server/recipes";
import { foodNamed } from "./swiss-week";

// A dish to cook, with short and long steps, and lines of every kind.

type Known = { food: string; amount: number; unit: Unit | null; uncertain?: boolean };
const LINES: Record<string, Known | "open"> = {
  "320 g rote Linsen, gut gespült": { food: "Rote Linsen", amount: 320, unit: "g" },
  "2 Zwiebeln, fein gehackt": { food: "Zwiebel", amount: 2, unit: null },
  "3 EL Rapsöl": { food: "Rapsöl", amount: 3, unit: "el" },
  "4 dl Kokosmilch": { food: "Kokosmilch", amount: 4, unit: "dl" },
  "300 g Spinat oder Mangold": { food: "Spinat", amount: 300, unit: "g", uncertain: true },
  "2 TL Garam Masala nach Grossmutters Art": "open",
  "Salz": "open",
};

export const DAL_STEPS = [
  "Die Zwiebeln im Öl glasig dünsten.",
  "Garam Masala dazugeben und kurz mitrösten, bis es duftet.",
  "Die Linsen und 8 dl Wasser beigeben, aufkochen und zugedeckt bei kleiner Hitze 15 Minuten köcheln lassen. Ab und zu umrühren, damit nichts am Boden festklebt.",
  "Die Kokosmilch dazugiessen und offen weiterköcheln, bis das Dal sämig ist und die Linsen zerfallen. Wird es zu dick, etwas heisses Wasser dazugeben. Unterdessen den Spinat waschen, gut abtropfen lassen, die groben Stiele entfernen und die Blätter in breite Streifen schneiden, damit sie im heissen Dal schnell zusammenfallen.",
  "Den Spinat unterheben und mit Salz abschmecken.",
];

type Dish = { title?: string; servings?: number | null; steps?: string[] };

export async function createDal(ctx: MemberCtx, { title = "Rote-Linsen-Dal mit Spinat", servings = 4, steps = DAL_STEPS }: Dish = {}) {
  const lines = Object.entries(LINES).map(async ([originalLine, known]): Promise<NewLine> => {
    const base = { originalLine, quantity: null, unit: null, foodWord: null, foodId: null, note: null, status: "unresolved", uncertain: false } as const;
    if (known === "open") return base;
    const { food, amount, unit, uncertain = false } = known;
    return { ...base, quantity: { min: amount, max: amount }, unit, foodWord: food, foodId: await foodNamed(food), status: "ok", uncertain };
  });
  return createRecipe(ctx, { title, servings, servingsText: null, steps, sourceUrl: null, imageId: null }, await Promise.all(lines));
}

type Meal = { id?: string; version?: number; date: string; recipeId: string; eaters: string[]; guests?: number; servingsToCook?: number };

export const planDinner = (ctx: MemberCtx, { eaters, guests = 0, servingsToCook = eaters.length + guests, ...meal }: Meal) =>
  saveMeal(ctx, { type: "recipe", slot: "abendessen", eaters, guests, servingsToCook, ...meal });

/** Longer than the button at the bottom ignores taps after it has become another one. */
export const lookAtIt = (page: Page) => page.waitForTimeout(600);
