/** The units of an ingredient line. The names are German, like the recipes, and are stored as they are. */
export const UNITS = [
  "g", "kg", "ml", "dl", "l", "el", "tl", "prise", "stueck", "zehe", "bund", "dose", "packung",
] as const;
export type Unit = (typeof UNITS)[number];

/** An amount or a range. Null if the recipe gives none. */
export type Quantity = { min: number; max: number } | null;

/** What one unit of a certain food weighs. `isCounted`: people count its pieces however many there are, as eggs. */
export type Portion = { unit: Unit; grams: number; isCounted?: true };

export const GRAMS: Partial<Record<Unit, number>> = { g: 1, kg: 1000 };
export const MILLILITRES: Partial<Record<Unit, number>> = { ml: 1, dl: 100, l: 1000, el: 15, tl: 5 };
const PINCH_GRAMS = 0.5;

/** Null if the food's portions do not tell the weight, or the amount is impossible. A range counts with its middle. */
export function toGrams(quantity: Quantity, unit: Unit | null, portions: Portion[]): number | null {
  // "2 Zwiebeln" has no unit and means pieces.
  const each = quantity && gramsOf(unit ?? "stueck", portions);
  if (!quantity || each === null || !isAmount(quantity.min) || !isAmount(quantity.max)) return null;
  return ((quantity.min + quantity.max) / 2) * each;
}

/** Whether a weight looks like a slip: over 5 kg for a piece or a pack, or far from the one that is known. */
export function isUnusualWeight({ unit, grams }: Portion, portions: Portion[]): boolean {
  const millilitres = MILLILITRES[unit];
  const known = gramsOf(unit, portions);
  const isTooHeavy = grams > (millilitres === undefined ? 5000 : 5 * millilitres);
  return isTooHeavy || (known !== null && (grams > 5 * known || grams < known / 5));
}

export const isAmount = (amount: number) => Number.isFinite(amount) && amount >= 0;

function gramsOf(unit: Unit, portions: Portion[]): number | null {
  const known = (wanted: Unit) => portions.find((portion) => portion.unit === wanted)?.grams;
  const own = GRAMS[unit] ?? known(unit);
  if (own !== undefined) return own;
  if (unit === "prise") return PINCH_GRAMS;
  const [millilitres, density] = [MILLILITRES[unit], known("ml")];
  return millilitres !== undefined && density !== undefined ? millilitres * density : null;
}
