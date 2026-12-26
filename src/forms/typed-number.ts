// How typed numbers are read, in the browser and on the server alike.

/** Complete groups of thousands with one kind of separator, as in 2’600, 2'600, 2.600, 2,600 and 2 600. */
const GROUPED = /^\d{1,3}(?=([\s.,'’]))(?:\1\d{3})+$/;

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
