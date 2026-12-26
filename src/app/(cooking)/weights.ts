import { readGrams } from "@/forms/typed-number";

/** As typed. */
export type Weights = { total: string; pot: string };
type Wrong = { field: keyof Weights; problem: "invalidWeight" | "potTooHeavy" };

/** More than any pot of a household. */
const MAX_GRAMS = 100_000;

/** The weight of the dish itself. Null if there is none yet, or if something is wrong. */
export function readWeights({ total, pot }: Weights): { grams: number | null; wrong?: Wrong } {
  const [whole, empty] = [wholeGrams(total), wholeGrams(pot) ?? 0];
  if (whole !== null && !(whole > 0 && whole <= MAX_GRAMS)) return { grams: null, wrong: { field: "total", problem: "invalidWeight" } };
  if (!(empty <= MAX_GRAMS)) return { grams: null, wrong: { field: "pot", problem: "invalidWeight" } };
  if (whole === null) return { grams: null };
  return empty < whole ? { grams: whole - empty } : { grams: null, wrong: { field: "pot", problem: "potTooHeavy" } };
}

/** "2.35" are more likely kilos than grams, so nobody gets an answer for them. */
function wholeGrams(typed: string): number | null {
  const grams = readGrams(typed);
  return grams === null || Number.isInteger(grams) ? grams : Number.NaN;
}
