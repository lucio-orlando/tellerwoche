import { MOST_PIECES } from "./display";
import { sumGrams } from "./grams";
import { isCounted, pieceWeight, SPARE } from "./shop-amount";
import type { Portion } from "./units";

const USUAL_GRAMS = [50, 100, 250, 500, 1000, 1500, 2000, 2500, 5000, 10_000];
const MAX_OFFERS = 3;
/** Amounts closer together than this read the same. */
const SAME = 1.02;
/** No two packs weigh the same, so a tenth more is not another number of them. */
const SAME_PACKS = 1.1;

/**
 * What somebody most likely buys who does not find exactly what is needed, in grams and always more: whole
 * packs or pieces if the household knows what one weighs, or else the usual sizes in a shop, as for more pieces
 * than anybody counts. What is counted in pieces always comes in whole ones, so its packs only count if they hold whole ones as well.
 */
export function packageSizes(needed: number, portions: readonly Portion[]): number[] {
  const piece = pieceWeight(portions);
  const pack = packWeight(portions, piece);
  const isWeighed = piece === null || (Math.round(needed / piece) + MAX_OFFERS > MOST_PIECES && !isCounted(portions));
  if (pack === null && isWeighed) return USUAL_GRAMS.filter((size) => size > needed * SAME).slice(0, MAX_OFFERS);
  const [each, next] = pack === null ? [piece!, Math.round(needed / piece!) + 1] : [pack, Math.floor((needed * SAME_PACKS) / pack) + 1];
  return Array.from({ length: MAX_OFFERS }, (_, more) => sumGrams([(next + more) * each]));
}

/** In whole pieces, if those are known. Null without a pack, or if it holds none or a part of one. */
function packWeight(portions: readonly Portion[], piece: number | null): number | null {
  const pack = portions.find(({ unit, grams }) => unit === "packung" && grams > 0)?.grams ?? null;
  if (pack === null || piece === null) return pack;
  const pieces = Math.round(pack / piece);
  return pieces > 0 && Math.abs(pack / piece - pieces) < SPARE ? pieces * piece : null;
}
