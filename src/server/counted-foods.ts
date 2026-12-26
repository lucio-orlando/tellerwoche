import type { Portion } from "@/domain/units";
import pieces from "../../data/portions.json" with { type: "json" };

const COUNTED = new Set(pieces.flatMap(({ food, counted }) => (counted ? [food] : [])));

/** Says of the pieces of an egg that people count them. The weight of one can be that of a household. */
export const withCounted = (sourceId: number | null, portions: Portion[]): Portion[] =>
  COUNTED.has(sourceId ?? NaN) ? portions.map((portion) => (portion.unit === "stueck" ? { ...portion, isCounted: true } : portion)) : portions;
