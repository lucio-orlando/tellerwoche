import type { Amount, ReadLine } from "./ingredient-line";
import type { Macros } from "./nutrition";
import { type Portion, toGrams } from "./units";

// Why a reading can be wrong although the app knows every word in the line: the fat may stay in the pan. No
// list of wordings decides that, as one that is missing would hide a wrong value. It is enough that the line
// says something of the kind, and that it matters for this food.

/** Fat for "frying", or for some other "purpose". */
export type Doubt = "frying" | "purpose";

export type DoubtedFood = { per100g: Macros; portions: Portion[] };

/** Per 100 g: oil, lard, butter and margarine, but no mayonnaise. */
const PURE_FAT = 76;
/** More than this stays in the pan. A litre of oil for frying is not eaten, but three spoons of it are. */
const MAX_EATEN_FAT = 50;

export function doubtOf({ purpose }: ReadLine, amount: Amount, food: DoubtedFood): Doubt | null {
  if (purpose && food.per100g.fat >= PURE_FAT && isMoreThanEaten(amount, food.portions)) {
    return purpose === "frying" ? "frying" : "purpose";
  }
  return null;
}

function isMoreThanEaten({ quantity, unit }: Amount, portions: Portion[]): boolean {
  const grams = toGrams(quantity, unit, portions);
  return grams === null || grams > MAX_EATEN_FAT;
}
