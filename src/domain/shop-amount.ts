import { sumGrams } from "./grams";
import type { Portion } from "./units";

/** No two pieces weigh the same, so nobody misses this share of one, and nobody buys another one for it. */
export const SPARE = 0.15;

/** Nobody halves one of three, and nobody counts more than twelve, unless they are eggs. */
const HALVES_BELOW = 3;
export const MOST_PIECES = 12;

const isSpare = (pieces: number) => sumGrams([pieces, -SPARE]) < 0;

/** Null for a food that nobody counts in pieces. */
export const pieceWeight = (portions: readonly Portion[]): number | null =>
  portions.find(({ unit, grams }) => unit === "stueck" && grams > 0)?.grams ?? null;

export const isCounted = (portions: readonly Portion[]): boolean => portions.some((portion) => portion.isCounted);

/** The number of pieces that stands before a weight, as people say it, or 0 if only the weight does. */
export function shownPieces(grams: number, portions: readonly Portion[]): number {
  const gramsPerPiece = pieceWeight(portions);
  if (gramsPerPiece === null) return 0;
  const pieces = sumGrams([grams / gramsPerPiece]);
  if (pieces < HALVES_BELOW) return Math.round(pieces * 2) / 2;
  return pieces <= MOST_PIECES || isCounted(portions) ? Math.round(pieces) : 0;
}

/**
 * What somebody buys who needs so much, in grams. Nobody can buy half a leek, so a food that is counted in
 * pieces comes in whole ones, and at least in one. The list shows this amount, and a tick books it. Two leeks for
 * a recipe with 2.1 count as all of it, or cooking would use more than there is and leave the stock in doubt.
 */
export function amountToBuy(needed: number, portions: readonly Portion[]): number {
  const piece = pieceWeight(portions);
  if (piece === null) return needed;
  const whole = Math.floor(needed / piece);
  const pieces = isSpare(needed / piece - whole) ? whole : whole + 1;
  return Math.max(sumGrams([Math.max(1, pieces) * piece]), needed);
}

/**
 * Whether what is there will do, although a bit is missing: two leeks for a recipe with 2.1. Of less than a
 * whole piece in all, every bit counts, or a recipe with a tenth of a cabbage would get none.
 */
export function isEnough({ missing, needed }: { missing: number; needed: number }, portions: readonly Portion[]): boolean {
  const piece = pieceWeight(portions);
  return piece !== null && needed >= piece && isSpare(missing / piece);
}
