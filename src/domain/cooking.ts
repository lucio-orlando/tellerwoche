import { apportion, WHOLE } from "./portions";
import { GRAMS, MILLILITRES, type Quantity, type Unit } from "./units";

// Everything about a dish that is reckoned while somebody cooks it.

export type Amount = {
  quantity: NonNullable<Quantity>;
  unit: Unit | null;
  /** Of the whole amount, if that is known. */
  grams: number | null;
};

/** Less than one of these is measured in the smaller unit. */
const SMALLER: Partial<Record<Unit, { unit: Unit; count: number }>> = {
  kg: { unit: "g", count: 1000 },
  l: { unit: "ml", count: 1000 },
  dl: { unit: "ml", count: 100 },
};

/**
 * The amount for another number of servings, as exact as somebody measures it in a kitchen. Only to be read while
 * cooking: neither the stock nor the nutrition is reckoned from it.
 */
export function scaleAmount({ quantity: { min, max }, unit, grams }: Amount, factor: number): Amount {
  const smaller = unit && min * factor < 1 ? SMALLER[unit] : undefined;
  const to = smaller?.unit ?? unit;
  const scale = (amount: number) => measurable(amount * factor * (smaller?.count ?? 1), to);
  return { quantity: { min: scale(min), max: scale(max) }, unit: to, grams: grams === null ? null : measurable(grams * factor, "g") };
}

/** What a jug or a scale for large amounts shows. */
const STEPS: Partial<Record<Unit, number>> = { dl: 0.1, l: 0.01, kg: 0.01 };
/** Grams and millilitres as a person would say them. Of yeast or salt, half a gram can be too much. */
const SMALL_STEPS = [{ below: 2, step: 0.1 }, { below: 10, step: 0.5 }, { below: 50, step: 1 }, { below: 200, step: 5 }, { below: Infinity, step: 10 }];
/** Parts that somebody can cut or spoon. Beside more than one, an eighth does not matter. */
const PARTS = { small: [1 / 8, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 5 / 8, 2 / 3, 3 / 4, 7 / 8, 1], large: [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1] };
/** From here on, nobody measures parts of it. */
const MANY = 10;

const isSpoon = (unit: Unit | null) => unit === "el" || unit === "tl";

/** What is there never becomes nothing. */
function measurable(amount: number, unit: Unit | null): number {
  const isMeasured = unit !== null && !isSpoon(unit) && (GRAMS[unit] ?? MILLILITRES[unit]) !== undefined;
  if (!isMeasured && amount < MANY) {
    const whole = Math.floor(amount);
    return whole + nearest(amount - whole, whole === 0 ? PARTS.small : PARTS.large);
  }
  const step = isMeasured ? (STEPS[unit] ?? SMALL_STEPS.find(({ below }) => amount < below)!.step) : 1;
  const rounded = Math.max(1, Math.round(amount / step)) * step;
  // No step is finer than a hundredth, so further digits are only noise.
  return Math.round(rounded * 100) / 100;
}

const nearest = (amount: number, parts: number[]) =>
  parts.reduce((best, part) => (Math.abs(part - amount) < Math.abs(best - amount) ? part : best));

/** An ingredient as the recipe has it, for the servings of the recipe. */
export type WrittenLine = {
  /** Null where nobody has confirmed the amount, and the wording can mean more than one. */
  amount: Amount | null;
  /** Whether the wording gives the same amount. A person may have corrected it. */
  isAsWritten: boolean;
  /** Whether the wording has any amount in it. */
  hasAmount: boolean;
};

/** More than this beside the exact amount, a spoon of yeast or salt can spoil a dish. */
const MAX_OFF = 0.15;

/**
 * What has to stand beside the wording of a line when `factor` times the recipe is cooked: the amount, or how
 * many times the written one it is, where the app is not sure which amount that is, or no spoon holds it. With
 * both, `times` is about the amount, as the wording says another.
 */
export function amountFor({ amount, isAsWritten, hasAmount }: WrittenLine, factor: number): { amount: Amount | null; times: number | null } {
  if (!amount) return { amount: null, times: hasAmount && factor !== 1 ? factor : null };
  if (factor === 1) return { amount: isAsWritten ? null : amount, times: null };
  const scaled = scaleAmount(amount, factor);
  const isOff = (end: "min" | "max") => Math.abs(scaled.quantity[end] / (amount.quantity[end] * factor) - 1) > MAX_OFF;
  if (isSpoon(amount.unit) && (isOff("min") || isOff("max"))) return { amount: isAsWritten ? null : amount, times: factor };
  return { amount: scaled, times: null };
}

/** Whole grams for each share of a dish. Together they are exactly what is on the scale. */
export const divideWeight = (grams: number, shares: number[]): number[] => apportion(shares, WHOLE, grams);
