import { shownPieces } from "@/domain/shop-amount";
import type { Portion } from "@/domain/units";
import { formatNumber, plural } from "./format";
import type { Locale } from "./locale";

/** `piece` holds the texts for a number of pieces, with {count} in them. */
type Language = { locale: Locale; piece: { one: string; other: string } };

/**
 * An amount as it is read in the shop: "1.5 kg", or "2 Stück (200 g)" if the food is counted in pieces.
 * Pieces are rounded as people say them, so the weight always stands beside them.
 */
export function displayAmount(grams: number, portions: readonly Portion[], { locale, piece }: Language): string {
  const weight = displayWeight(grams, locale);
  const pieces = shownPieces(grams, portions);
  return pieces > 0 ? `${plural(piece, pieces, locale)} (${weight})` : weight;
}

/** Only one of the two, for an amount that nobody has to know exactly. */
export function displayRoughly(grams: number, portions: readonly Portion[], { locale, piece }: Language): string {
  const pieces = shownPieces(grams, portions);
  return pieces > 0 ? plural(piece, pieces, locale) : displayWeight(grams, locale);
}

// The signs for grams and kilograms are the same in every language.
function displayWeight(grams: number, locale: Locale): string {
  if (Math.round(grams) >= 1000) return `${formatNumber(grams / 1000, locale, { maximumFractionDigits: 2 })} kg`;
  // Something is there, so it is not shown as 0 g.
  if (grams > 0 && grams < 0.05) return `< ${formatNumber(0.1, locale)} g`;
  return `${formatNumber(grams, locale, { maximumFractionDigits: grams < 10 ? 1 : 0 })} g`;
}
