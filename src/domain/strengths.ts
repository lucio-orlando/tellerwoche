import { hasNoValues, type Line } from "./nutrition";
import { isAmount } from "./units";

// What is in a recipe, for a ranking of all recipes by one thing at a time. There is no grade for everything together: it
// would hide what it is made of, and call coconut milk in a dish of lentils bad.

/** What is only known of some foods, in grams. Null if neither the source nor the package says it. */
export type Extras = { fibre: number | null; saturatedFat: number | null };
export const EXTRAS = ["fibre", "saturatedFat"] as const satisfies (keyof Extras)[];
export const NO_EXTRAS: Extras = { fibre: null, saturatedFat: null };

/** In the order in which they are offered. */
export const CATEGORIES = ["protein", "fibre", "produce", "saturatedFat", "kcal"] as const;
export type Category = (typeof CATEGORIES)[number];

/** `isProduce`: vegetables and fruit, but neither juice nor anything dried, and no potatoes. Null if nobody has said so of an own food. */
export type MeasuredLine = Line & { extras: Extras | null; isProduce: boolean | null };

/**
 * `value` is what counts, as it is shown: percent of the energy for protein and saturated fat, grams per 100 kcal for fibre,
 * and per serving grams of vegetables and fruit, or kcal. `grams` is how much of it is in a serving.
 */
type Known = { value: number; grams: number | null };
/** Why there is no value. A guess of 0 would make a recipe look better or worse than it is. */
type Unknown = { gap: "servings" | "ingredients" | "energy" } | { gap: "values"; lines: number };
export type Measure = Known | Unknown;
export type Measures = Record<Category, Measure>;

/** Kcal in a gram. */
const ENERGY = { protein: 4, saturatedFat: 9 };

/**
 * From where on something is a strength. For protein and fibre, food may say so of itself in the EU and in Switzerland ("high
 * protein", "high fibre"), and little saturated fat must not be more than that share of the energy. 240 g of vegetables and
 * fruit are two of the five portions for a day.
 */
const LIMITS: Partial<Record<Category, { from: number } | { upTo: number }>> = {
  protein: { from: 20 },
  fibre: { from: 3 },
  produce: { from: 240 },
  saturatedFat: { upTo: 10 },
};
export const limitOf = (category: Category): number | null => {
  const limit = LIMITS[category];
  return limit ? ("from" in limit ? limit.from : limit.upTo) : null;
};
const LEAST_FIRST = new Set<Category>(["saturatedFat", "kcal"]);
export const isLeastFirst = (category: Category): boolean => LEAST_FIRST.has(category);

export const isKnown = (measure: Measure): measure is Known => "value" in measure;

export function isStrength(category: Category, measure: Measure): boolean {
  const limit = LIMITS[category];
  if (!limit || !isKnown(measure)) return false;
  return "from" in limit ? measure.value >= limit.from : measure.value <= limit.upTo;
}

/** What is in one serving of a recipe. */
export function measuresOf(lines: MeasuredLine[], servings: number | null): Measures {
  const counted = lines.filter(({ status }) => status === "ok");
  const sum = (amountIn: (line: MeasuredLine) => number | null): number | Unknown => {
    if (counted.length === 0) return { gap: "ingredients" };
    if (servings === null) return { gap: "servings" };
    const amounts = counted.map(amountIn);
    const missing = amounts.filter((amount) => amount === null).length;
    if (missing > 0) return { gap: "values", lines: missing };
    return amounts.reduce<number>((total, amount) => total + amount!, 0) / servings;
  };
  const kcal = sum((line) => amountOf(line, line.per100g?.kcal));
  const perEnergy = (grams: number | Unknown, valueOf: (grams: number, kcal: number) => number): Measure => {
    if (typeof grams !== "number") return grams;
    if (typeof kcal !== "number") return kcal;
    return kcal > 0 ? { value: valueOf(grams, kcal), grams } : { gap: "energy" };
  };
  const share = (perGram: number) => (grams: number, energy: number) => Math.min(100, Math.round((100 * perGram * grams) / energy));
  const produce = sum(produceIn);
  return {
    protein: perEnergy(sum((line) => amountOf(line, line.per100g?.protein)), share(ENERGY.protein)),
    fibre: perEnergy(sum((line) => amountOf(line, line.extras?.fibre)), (grams, energy) => Math.round((1000 * grams) / energy) / 10),
    produce: typeof produce === "number" ? { value: Math.round(produce), grams: produce } : produce,
    // Without any fat, none of it is saturated.
    saturatedFat: perEnergy(sum((line) => amountOf(line, line.per100g?.fat === 0 ? 0 : line.extras?.saturatedFat)), share(ENERGY.saturatedFat)),
    kcal: typeof kcal !== "number" ? kcal : kcal > 0 ? { value: Math.round(kcal), grams: null } : { gap: "energy" },
  };
}

/** Of salt and the like, nobody has to know the weight. */
function amountOf({ grams, per100g }: MeasuredLine, inHundred: number | null | undefined): number | null {
  if (per100g !== null && hasNoValues(per100g) && !inHundred) return 0;
  if (grams === null || !isAmount(grams) || inHundred === null || inHundred === undefined) return null;
  return (grams * inHundred) / 100;
}

/** A food that is none of them has none of them, also without a weight. */
function produceIn({ grams, per100g, isProduce }: MeasuredLine): number | null {
  if (per100g !== null && (isProduce === false || hasNoValues(per100g))) return 0;
  return per100g === null || isProduce === null || grams === null || !isAmount(grams) ? null : grams;
}

export type Ranked<T> = { item: T; value: number; grams: number | null; place: number };

/** The best first. Equal ones share a place, and stay in the order in which they came. What has no value is left out. */
export function ranked<T extends { measures: Measures }>(items: T[], category: Category): Ranked<T>[] {
  const direction = isLeastFirst(category) ? 1 : -1;
  const known = items
    .flatMap((item) => {
      const measure = item.measures[category];
      return isKnown(measure) ? [{ item, ...measure }] : [];
    })
    .sort((a, b) => direction * (a.value - b.value));
  return known.map((entry) => ({ ...entry, place: 1 + known.findIndex(({ value }) => value === entry.value) }));
}
