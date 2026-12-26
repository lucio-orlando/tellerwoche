import { sumGrams } from "@/domain/grams";

// How typed numbers are read, in the browser and on the server alike.

/** Complete groups of thousands with one kind of separator, as in 2’600, 2'600, 2.600, 2,600 and 2 600, but not 0.125. */
const GROUPED = /^[1-9]\d{0,2}(?=([\s.,'’]))(?:\1\d{3})+$/;

/**
 * Null for an empty field, and NaN for anything that is not a whole number. "2.6" stays wrong, as
 * leaving out the point would turn it into 26.
 */
export function wholeNumber(typed: string): number | null {
  const text = typed.trim();
  if (text === "") return null;
  if (GROUPED.test(text)) return Number(text.replace(/\D/g, ""));
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

/** Null for an empty field, and NaN for anything but a number with at most one point or comma. */
export function decimalNumber(typed: string): number | null {
  const text = typed.trim();
  if (text === "") return null;
  return /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : Number.NaN;
}

/**
 * For every field with a weight: in grams, unless somebody types "kg". Null for an empty field, and NaN if it is no
 * number. In grams, "1.500" is far more likely 1500 than one and a half, and in kilos it is the other way round.
 */
export function readGrams(typed: string): number | null {
  const text = typed.trim().toLowerCase();
  if (text === "") return null;
  const number = text.replace(/k?g$/, "");
  const [whole, decimal] = [wholeNumber(number) ?? Number.NaN, decimalNumber(number) ?? Number.NaN];
  if (text.endsWith("kg")) return sumGrams([1000 * (Number.isNaN(decimal) ? whole : decimal)]);
  return Number.isNaN(whole) ? decimal : whole;
}
