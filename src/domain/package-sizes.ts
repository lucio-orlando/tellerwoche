import { sumGrams } from "./grams";
import type { Portion } from "./units";

const USUAL_GRAMS = [50, 100, 250, 500, 1000, 1500, 2000, 2500, 5000, 10_000];
const MAX_OFFERS = 3;
/** Amounts closer together than this read the same. */
const SAME = 1.02;
/** No two pieces weigh the same, so a tenth more is not another number of them. */
const SAME_PIECES = 1.1;

/**
 * What somebody most likely buys who does not find exactly what is needed, in grams and always more: whole
 * packs or pieces if the household knows what one weighs, or else the usual sizes in a shop.
 */
export function packageSizes(needed: number, portions: readonly Portion[]): number[] {
  const weightOf = (wanted: Portion["unit"]) => portions.find(({ unit, grams }) => unit === wanted && grams > 0)?.grams;
  const each = weightOf("packung") ?? weightOf("stueck");
  if (each === undefined) return USUAL_GRAMS.filter((size) => size > needed * SAME).slice(0, MAX_OFFERS);
  const next = Math.floor((needed * SAME_PIECES) / each) + 1;
  return Array.from({ length: MAX_OFFERS }, (_, more) => sumGrams([(next + more) * each]));
}
