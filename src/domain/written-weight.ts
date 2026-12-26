import type { Amount, ReadLine } from "./ingredient-line";
import { type Portion, type Quantity, toGrams, type Unit } from "./units";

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
 * What a written weight means where that depends on the food: on a can or jar, or beside several pieces.
 * Null for all other lines. Certain is only what fits the usual weight of the food.
 */
export function weighWritten(line: ReadLine, portions: Portion[]): WrittenWeight | null {
  if (line.can) return weighCans(line, line.can, portions);
  return line.pieces && weighPieces(line.pieces, portions);
}

function weighCans({ quantity, unit }: Amount, can: NonNullable<ReadLine["can"]>, portions: Portion[]): WrittenWeight {
  const usual = usualGrams("dose", portions);
  const open = { quantity, unit, isSure: false, includesLiquid: false };
  if (usual === undefined) return open;
  const written = gramsOf(can.each, portions);
  const isDrained = isDrainedWeight(usual);
  // Twice the drained weight can as well be that of one can with its liquid.
  const sizes = isDrained ? [1, 1 / 2] : [1, 1 / 2, 2];
  if (sizes.some((size) => Math.abs(written / (usual * size) - 1) < TOLERANCE)) return { ...open, isSure: true };
  if (!isDrained || written < usual) return open;
  return { quantity: times(can.count, usual), unit: "g", isSure: false, includesLiquid: true };
}

/** "4 Pouletbrüstchen (600 g)" weigh that together, "2 Mozzarella (150 g)" each. */
function weighPieces({ count, written }: NonNullable<ReadLine["pieces"]>, portions: Portion[]): WrittenWeight {
  const usual = usualGrams("stueck", portions);
  const grams = gramsOf(written, portions);
  const isUsual = (piece: number) => usual !== undefined && piece < usual * 1.6 && piece > usual / 1.6;
  const [canBeAll, canBeEach] = [isUsual(grams / ((count.min + count.max) / 2)), isUsual(grams)];
  if (canBeEach && !canBeAll) return { quantity: times(count, grams), unit: "g", isSure: false, includesLiquid: false };
  return { ...written, isSure: canBeAll && !canBeEach, includesLiquid: false };
}

const usualGrams = (unit: Unit, portions: Portion[]) => portions.find((portion) => portion.unit === unit)?.grams;

/** Without a density, a millilitre is close enough to a gram. */
const gramsOf = ({ quantity, unit }: Amount, portions: Portion[]) => toGrams(quantity, unit, [...portions, { unit: "ml", grams: 1 }])!;

const times = ({ min, max }: NonNullable<Quantity>, factor: number) => ({ min: min * factor, max: max * factor });
