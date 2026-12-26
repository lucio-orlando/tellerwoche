import type { Section } from "./food";
import type { Amount, ReadLine } from "./ingredient-line";
import type { Macros } from "./nutrition";
import { type Portion, toGrams } from "./units";

// Why a reading can be wrong although the app knows every word in the line: the fat may stay in the pan, and
// the food may be cooked already. No list of wordings decides that, as one that is missing would hide a
// wrong value. It is enough that the line says something of the kind, and that it matters for this food.

/** Fat for "frying", or for some other "purpose" that the line may leave out, and food that is "cooked". */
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
/** More than this is for something else, even if only the title above the line says so. */
const MAX_FAT = 500;

export function doubtOf({ purpose, state }: ReadLine, amount: Amount, food: DoubtedFood): Doubt | null {
  if (food.per100g.fat >= PURE_FAT) {
    const grams = mostGrams(amount, food.portions);
    if (purpose && (grams === null || grams > MAX_EATEN_FAT)) return purpose === "frying" ? "frying" : "purpose";
    if (grams !== null && grams > MAX_FAT) return "purpose";
  }
  const { cooked } = food;
  if (!cooked || !state) return null;
  const isMeantCooked = state === "served" || cooked.boiledId !== null || (state === "pulled" && food.section === "fleisch_fisch");
  return isMeantCooked ? "cooked" : null;
}

/** Of a range, its upper end. */
const mostGrams = ({ quantity, unit }: Amount, portions: Portion[]) =>
  toGrams(quantity && { min: quantity.max, max: quantity.max }, unit, portions);
