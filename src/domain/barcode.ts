export type Barcode = { kind: "product"; code: string } | { kind: "shop_label" };

/** "incomplete": no barcode has so many digits. "mistyped": the check digit does not fit the others. */
export type NumberProblem = "incomplete" | "mistyped";

/** Room for 13 digits and what people type or paste between them. */
const MAX_LENGTH = 40;
const DIGITS = /^(?:\d{8}|\d{12,13})$/;

/**
 * Reads a scanned or typed EAN-13, EAN-8 or UPC-A. Null if it is none or its check digit is wrong.
 *
 * They are one system of numbers, filled up with zeros on the left, and scanners differ in how many of
 * these they report. So that a product has a single code, it always gets 13 digits, except that five
 * leading zeros mark an EAN-8, which keeps its 8.
 */
export function parseBarcode(raw: string): Barcode | null {
  if (raw.length > MAX_LENGTH) return null;
  const digits = withoutGaps(raw);
  // Zeros alone would pass the check, and are what people type for "no number".
  if (!DIGITS.test(digits) || /^0+$/.test(digits) || !isChecked(digits)) return null;

  const filled = digits.padStart(13, "0");
  const code = filled.startsWith("00000") ? filled.slice(5) : filled;
  return isShopLabel(code) ? { kind: "shop_label" } : { kind: "product", code };
}

/** Why a typed number is none of `parseBarcode`, or null if it is one. */
export function numberProblem(typed: string): NumberProblem | null {
  if (parseBarcode(typed)) return null;
  return DIGITS.test(withoutGaps(typed)) ? "mistyped" : "incomplete";
}

/** Drops spaces, invisible characters, and hyphens between digits. In front of a number they would be a sign. */
export const withoutGaps = (number: string) => number.replace(/[\s\p{Cf}]/gu, "").replace(/\b\p{Pd}\b/gu, "");

/**
 * Labels from the shop's own scales have the price or weight inside and begin with 20 to 29, or as a UPC-A
 * with 2, before which a 0 was put. An EAN-8 has no room for a price: beginning with 2, it is a product of
 * one shop chain, and only unique there.
 */
const isShopLabel = (code: string) => code.length === 13 && /^0?2/.test(code);

/** From the right, the digits count once and three times in turn, and the total has to end in 0. */
function isChecked(digits: string): boolean {
  const total = [...digits].reverse().reduce((sum, digit, i) => sum + Number(digit) * (i % 2 === 0 ? 1 : 3), 0);
  return total % 10 === 0;
}
