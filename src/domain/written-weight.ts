import { type Amount, isWeightUnit, type ReadLine } from "./ingredient-line";
import { GRAMS, type Portion, type Quantity, toGrams, type Unit } from "./units";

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
 * Null for all other lines. Certain is only what fits the usual weight of the food, or is called the drained
 * weight, or can only be that once the household has confirmed the food.
 */
export function weighWritten(
  line: ReadLine,
  food: Weighable = { portions: [], canContent: null },
  isConfirmed = false,
): WrittenWeight | null {
  if (line.can) return weighCans(line, line.can, food);
  if (line.drainedCans) return weighDrainedCans(line.drainedCans, food);
  if (line.isCanned && canHoldLiquid(line, food)) return weighFromCan(line, food, isConfirmed);
  return line.pieces && weighPieces(line.pieces, food.portions);
}

function weighCans(line: ReadLine, { count, each, isSmall, isDrained }: Can, { portions, canContent }: Weighable): WrittenWeight | null {
  const isFull = canContent === "whole" || canContent === "noLiquid";
  // Two weights, but nothing to drain.
  if (!line.isClear && canContent === "whole") return null;
  const { quantity, unit } = line.isClear ? line : { quantity: times(count, each.quantity!), unit: each.unit };
  const open = { quantity, unit, isSure: false, includesLiquid: false };
  const sure = { ...open, isSure: true };
  if (canContent === "noLiquid") return sure;
  // On a single can there is nothing else that it could mean. With tomatoes, the juice counts as well.
  if (isDrained && !isSmall && count.max === 1 && canContent !== "whole") return sure;
  const usual = usualGrams("dose", portions);
  if (usual === undefined) return open;
  const written = gramsOf(each, portions);
  if (isFull) return [1, 1 / 2, 2].some((size) => isCloseTo(written, usual * size, TOLERANCE)) ? sure : open;
  // A small can may weigh as much with its liquid. So may one that is not called the drained weight.
  if (isCloseTo(written, usual, DRAINED_TOLERANCE) && !isSmall) return isDrained ? sure : open;
  if (canContent === null || isDrained) return open;
  return { quantity: scaled(count, withoutLiquid(written, usual)), unit: "g", isSure: false, includesLiquid: true };
}

/** "3 Dosen (Abtropfgewicht 720 g)" weigh that together if one of them usually weighs a third of it. */
function weighDrainedCans({ count, written, hasSize }: NonNullable<ReadLine["drainedCans"]>, { portions, canContent }: Weighable): WrittenWeight | null {
  const usual = usualGrams("dose", portions);
  if (canContent !== "drained" || usual === undefined) return null;
  const grams = gramsOf(written, portions);
  if (isCloseTo(grams / averageOf(count), usual, DRAINED_TOLERANCE)) {
    // The same stands on every single can of the double size, and nobody calls the usual ones big.
    return { ...written, isSure: !hasSize && !isCloseTo(grams, usual * 2, DRAINED_TOLERANCE), includesLiquid: false };
  }
  if (!isCloseTo(grams, usual, DRAINED_TOLERANCE)) return null;
  return { quantity: scaled(count, grams), unit: "g", isSure: false, includesLiquid: false };
}

/** Where nobody has said it, what is weighed may lie in a liquid. A drink is measured. */
const canHoldLiquid = ({ unit }: ReadLine, { canContent }: Weighable) =>
  canContent === "drained" || (canContent === null && unit !== null && GRAMS[unit] !== undefined);

/**
 * "400 g canned chickpeas" can be the weight of one can too, whatever the food. "150 g" of them is less than
 * even a small can weighs with its liquid.
 */
function weighFromCan(
  { quantity, unit, isClear, isDrained }: ReadLine,
  { portions, canContent }: Weighable,
  isConfirmed: boolean,
): WrittenWeight | null {
  if (!isClear || !quantity || !isWeightUnit(unit)) return null;
  const usual = canContent === "drained" ? usualGrams("dose", portions) : undefined;
  const canBeWhole = usual !== undefined && gramsOf({ quantity, unit }, portions) > (usual / DRAINED_SHARE / 2) * (1 - TOLERANCE);
  return { quantity, unit, isSure: isDrained || (isConfirmed && !canBeWhole), includesLiquid: false };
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
  const [canBeAll, canBeEach] = [isUsual(grams / averageOf(count)), isUsual(grams)];
  if (canBeEach && !canBeAll) return { quantity: scaled(count, grams), unit: "g", isSure: false, includesLiquid: false };
  return { ...written, isSure: canBeAll && !canBeEach, includesLiquid: false };
}

const averageOf = ({ min, max }: NonNullable<Quantity>) => (min + max) / 2;
const isCloseTo = (grams: number, usual: number, tolerance: number) => Math.abs(grams / usual - 1) < tolerance;
const usualGrams = (unit: Unit, portions: Portion[]) => portions.find((portion) => portion.unit === unit)?.grams;

/** Without a density, a millilitre is close enough to a gram. */
const gramsOf = ({ quantity, unit }: Amount, portions: Portion[]) => toGrams(quantity, unit, [...portions, { unit: "ml", grams: 1 }])!;

const scaled = ({ min, max }: NonNullable<Quantity>, factor: number) => ({ min: min * factor, max: max * factor });
const times = (a: NonNullable<Quantity>, b: NonNullable<Quantity>) => ({ min: a.min * b.min, max: a.max * b.max });
