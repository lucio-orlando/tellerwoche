import { parseBarcode } from "@/domain/barcode";

/** "incomplete": no barcode has so many digits. "mistyped": the check digit does not fit the others. */
export type NumberProblem = "incomplete" | "mistyped";

export function problemOf(typed: string): NumberProblem | null {
  if (parseBarcode(typed)) return null;
  return /^(?:\d{8}|\d{12,13})$/.test(typed.replace(/\s/g, "")) ? "mistyped" : "incomplete";
}
