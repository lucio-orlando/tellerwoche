import type { Section } from "./food";
import type { Amount, ReadLine } from "./ingredient-line";
import type { Macros } from "./nutrition";
import { type Portion, toGrams } from "./units";

// Why a reading can be wrong although the app knows every word in the line: the fat may stay in the pan, and
// the food may be cooked already. No list of wordings decides that, as one that is missing would hide a
// wrong value. It is enough that the line says something of the kind, and that it matters for this food.

/** Fat for "frying", or for some other "purpose", and food that is "cooked". */
export type Doubt = "frying" | "purpose" | "cooked";

export type DoubtedFood = {
  per100g: Macros;
  portions: Portion[];
  section: Section;
  /** Whether it is also eaten cooked, and if it takes up water then, which food that is. */
  cooked: Cooked | null;
};
export type Cooked = { boiledId: string | null };

/** Per 100 g: oil, lard, butter and margarine, but no mayonnaise. */
const PURE_FAT = 76;
/** More than this stays in the pan. A litre of oil for frying is not eaten, but three spoons of it are. */
const MAX_EATEN_FAT = 50;

export function doubtOf({ purpose, state }: ReadLine, amount: Amount, food: DoubtedFood): Doubt | null {
  if (purpose && food.per100g.fat >= PURE_FAT && isMoreThanEaten(amount, food.portions)) {
    return purpose === "frying" ? "frying" : "purpose";
  }
  const { cooked } = food;
  if (!cooked || !state) return null;
  const isMeantCooked = state === "served" || cooked.boiledId !== null || (state === "pulled" && food.section === "fleisch_fisch");
  return isMeantCooked ? "cooked" : null;
}

function isMoreThanEaten({ quantity, unit }: Amount, portions: Portion[]): boolean {
  const grams = toGrams(quantity, unit, portions);
  return grams === null || grams > MAX_EATEN_FAT;
}
