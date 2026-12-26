import { fill, formatNumber, plural } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";
import { pieceWeight } from "./shop-amount";
import type { Portion } from "./units";

/** `piece` holds the texts for a number of pieces, with {count} in them. */
type Language = { locale: Locale; piece: { one: string; other: string } };

/**
 * An amount as it is read in the shop: "1.5 kg", or "2 Stück (200 g)" if the food is counted in pieces.
 * Pieces are rounded to halves, so the weight always stands beside them.
 */
export function displayAmount(grams: number, portions: readonly Portion[], { locale, piece }: Language): string {
  const weight = displayWeight(grams, locale);
  const pieces = piecesOf(grams, portions);
  return pieces > 0 ? `${plural(piece, pieces, locale)} (${weight})` : weight;
}

/** The same in a few words, for an amount that nobody has to know exactly: `about` holds the text for a weight. */
export function displayRoughly(grams: number, portions: readonly Portion[], { about, ...language }: Language & { about: string }): string {
  const pieces = piecesOf(grams, portions);
  return pieces > 0 ? plural(language.piece, pieces, language.locale) : fill(about, { amount: displayWeight(grams, language.locale) });
}

function piecesOf(grams: number, portions: readonly Portion[]): number {
  const gramsPerPiece = pieceWeight(portions);
  return gramsPerPiece ? Math.round((grams / gramsPerPiece) * 2) / 2 : 0;
}

// The signs for grams and kilograms are the same in every language.
function displayWeight(grams: number, locale: Locale): string {
  if (Math.round(grams) >= 1000) return `${formatNumber(grams / 1000, locale, { maximumFractionDigits: 2 })} kg`;
  // Something is there, so it is not shown as 0 g.
  if (grams > 0 && grams < 0.05) return `< ${formatNumber(0.1, locale)} g`;
  return `${formatNumber(grams, locale, { maximumFractionDigits: grams < 10 ? 1 : 0 })} g`;
}
