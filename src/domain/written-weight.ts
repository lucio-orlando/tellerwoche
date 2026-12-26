import type { Amount, ReadLine } from "./ingredient-line";
import { type Portion, type Quantity, toGrams } from "./units";

/** Tomatoes and coconut milk fill their can of 400 g. A usual weight below that is a drained one. */
export const isDrainedWeight = (grams: number) => grams < 400;
/** 15 %, and a little for the rounding. */
const TOLERANCE = 0.1501;

export type WrittenWeight = Amount & {
  isSure: boolean;
  /** Whether the line gives the weight with the liquid, and `quantity` the one without. */
  includesLiquid: boolean;
};

/**
 * What counts of the weight that stands on a can or jar, or null if the line is about something else.
 * Certain is only what fits the usual weight of this food in a can.
 */
export function weighWritten({ can, quantity, unit }: ReadLine, portions: Portion[]): WrittenWeight | null {
  if (!can) return null;
  const usual = portions.find((portion) => portion.unit === "dose")?.grams;
  const open = { quantity, unit, isSure: false, includesLiquid: false };
  if (usual === undefined) return open;
  // Without a density, a millilitre is close enough to a gram.
  const written = toGrams(can.each.quantity, can.each.unit, [...portions, { unit: "ml", grams: 1 }])!;
  const isDrained = isDrainedWeight(usual);
  // Twice the drained weight can as well be that of one can with its liquid.
  const sizes = isDrained ? [1, 1 / 2] : [1, 1 / 2, 2];
  if (sizes.some((size) => Math.abs(written / (usual * size) - 1) < TOLERANCE)) return { ...open, isSure: true };
  if (!isDrained || written < usual) return open;
  return { quantity: times(can.count, usual), unit: "g", isSure: false, includesLiquid: true };
}

const times = ({ min, max }: NonNullable<Quantity>, factor: number) => ({ min: min * factor, max: max * factor });
