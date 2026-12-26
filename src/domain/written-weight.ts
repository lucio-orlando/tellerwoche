import { type Amount, isWeightUnit, type ReadLine } from "./ingredient-line";
import { type Portion, type Quantity, toGrams, type Unit } from "./units";

/**
 * What a can or jar of a food holds: food that fills it, food in a liquid that does not count, or something
 * that has no liquid, such as honey. The usual weight of a can means the content, or what is left of it.
 */
export type CanContent = "whole" | "drained" | "noLiquid";
/** What is needed of a food. Null if nobody has said what its cans hold. */
export type Weighable = { portions: Portion[]; canContent: CanContent | null };

/** 15 % and 8 %, and a little for the rounding. */
const [TOLERANCE, DRAINED_TOLERANCE] = [0.1501, 0.0801];
/** How much of a can is left without the liquid, roughly. */
const DRAINED_SHARE = 0.6;

type Can = NonNullable<ReadLine["can"]>;

export type WrittenWeight = Amount & {
  isSure: boolean;
  /** Whether the line gives the weight with the liquid, and `quantity` the one without. */
  includesLiquid: boolean;
};

/**
 * What a written weight means where that depends on the food: on a can or jar, or beside several pieces.
 * Null for all other lines. Certain is only what fits the usual weight of the food.
 */
export function weighWritten(line: ReadLine, food: Weighable = { portions: [], canContent: null }): WrittenWeight | null {
  if (line.can) return weighCans(line, line.can, food);
  if (line.isCanned && food.canContent === "drained") return weighFromCan(line, food.portions);
  return line.pieces && weighPieces(line.pieces, food.portions);
}

function weighCans(line: ReadLine, { count, each, isSmall, drained }: Can, { portions, canContent }: Weighable): WrittenWeight | null {
  const isFull = canContent === "whole" || canContent === "noLiquid";
  // Two weights, but nothing to drain.
  if (!line.isClear && isFull) return null;
  const { quantity, unit } = line.isClear ? line : { quantity: times(count, each.quantity!), unit: each.unit };
  const open = { quantity, unit, isSure: false, includesLiquid: false };
  const sure = { ...open, isSure: true };
  if (canContent === "noLiquid") return sure;
  const usual = usualGrams("dose", portions);
  if (usual === undefined) return open;
  const written = gramsOf(each, portions);
  const isCloseTo = (grams: number, tolerance: number) => Math.abs(written / grams - 1) < tolerance;
  if (isFull) return [1, 1 / 2, 2].some((size) => isCloseTo(usual * size, TOLERANCE)) ? sure : open;
  // A small can may weigh as much with its liquid. So may one of which nobody says that it is drained.
  if (isCloseTo(usual, DRAINED_TOLERANCE) && !isSmall) return drained ? sure : open;
  if (canContent === null || drained === "weight") return open;
  return { quantity: scaled(count, withoutLiquid(written, usual)), unit: "g", isSure: false, includesLiquid: true };
}

/** "400 g canned chickpeas" can be the weight of one can too. */
function weighFromCan({ quantity, unit, isClear, isDrained }: ReadLine, portions: Portion[]): WrittenWeight | null {
  if (!isClear || !quantity || !isWeightUnit(unit)) return null;
  const usual = usualGrams("dose", portions);
  const isUsual = usual !== undefined && Math.abs(gramsOf({ quantity, unit }, portions) / usual - 1) < DRAINED_TOLERANCE;
  return { quantity, unit, isSure: isDrained && isUsual, includesLiquid: false };
}

/** The usual drained weight, unless the can is clearly a smaller or a bigger one. */
function withoutLiquid(written: number, usual: number): number {
  const drained = written * DRAINED_SHARE;
  return drained < usual * 1.5 && drained > usual / 1.5 ? usual : Math.round(drained / 10) * 10;
}

/** "4 Pouletbrüstchen (600 g)" weigh that together, "2 Mozzarella (150 g)" each. */
function weighPieces({ count, written }: NonNullable<ReadLine["pieces"]>, portions: Portion[]): WrittenWeight {
  const usual = usualGrams("stueck", portions);
  const grams = gramsOf(written, portions);
  const isUsual = (piece: number) => usual !== undefined && piece < usual * 1.6 && piece > usual / 1.6;
  const [canBeAll, canBeEach] = [isUsual(grams / ((count.min + count.max) / 2)), isUsual(grams)];
  if (canBeEach && !canBeAll) return { quantity: scaled(count, grams), unit: "g", isSure: false, includesLiquid: false };
  return { ...written, isSure: canBeAll && !canBeEach, includesLiquid: false };
}

const usualGrams = (unit: Unit, portions: Portion[]) => portions.find((portion) => portion.unit === unit)?.grams;

/** Without a density, a millilitre is close enough to a gram. */
const gramsOf = ({ quantity, unit }: Amount, portions: Portion[]) => toGrams(quantity, unit, [...portions, { unit: "ml", grams: 1 }])!;

const scaled = ({ min, max }: NonNullable<Quantity>, factor: number) => ({ min: min * factor, max: max * factor });
const times = (a: NonNullable<Quantity>, b: NonNullable<Quantity>) => ({ min: a.min * b.min, max: a.max * b.max });
