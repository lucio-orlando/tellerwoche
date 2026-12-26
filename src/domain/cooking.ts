import { apportion, WHOLE } from "./portions";
import { GRAMS, MILLILITRES, type Quantity, type Unit } from "./units";

// Everything about a dish that is reckoned while somebody cooks it.

export type Amount = {
  quantity: NonNullable<Quantity>;
  unit: Unit | null;
  /** Of the whole amount, if that is known. */
  grams: number | null;
};

/** The amount for another number of servings, as exact as somebody can measure it in a kitchen. */
export function scaleAmount({ quantity: { min, max }, unit, grams }: Amount, factor: number): Amount {
  const scale = (amount: number) => measurable(amount * factor, unit);
  return { quantity: { min: scale(min), max: scale(max) }, unit, grams: grams === null ? null : grams * factor };
}

/** What a scale or a jug shows. */
const STEPS: Partial<Record<Unit, number>> = { dl: 0.1, l: 0.01, kg: 0.01 };
/** Parts that somebody can cut or spoon. Beside more than one, an eighth does not matter. */
const PARTS = { small: [1 / 8, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 5 / 8, 2 / 3, 3 / 4, 7 / 8, 1], large: [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1] };
/** From here on, nobody measures parts of it. */
const MANY = 10;

/** What is there never becomes nothing. */
function measurable(amount: number, unit: Unit | null): number {
  const isSpoon = unit === "el" || unit === "tl";
  const isMeasured = unit !== null && !isSpoon && (GRAMS[unit] ?? MILLILITRES[unit]) !== undefined;
  if (!isMeasured && amount < MANY) {
    const whole = Math.floor(amount);
    return whole + nearest(amount - whole, whole === 0 ? PARTS.small : PARTS.large);
  }
  const step = (isMeasured && STEPS[unit]) || (amount < MANY ? 0.1 : 1);
  // Divided by a whole number, so that no digits appear at the end.
  const perUnit = Math.round(1 / step);
  return Math.max(1, Math.round(amount * perUnit)) / perUnit;
}

const nearest = (amount: number, parts: number[]) =>
  parts.reduce((best, part) => (Math.abs(part - amount) < Math.abs(best - amount) ? part : best));

/** An ingredient as the recipe has it, for the servings of the recipe. */
export type WrittenLine = {
  /** Null as long as nobody has confirmed what the line means. */
  amount: Amount | null;
  /** Whether the wording gives the same amount. A person may have corrected it. */
  isAsWritten: boolean;
  /** Whether the wording has any amount in it. */
  hasAmount: boolean;
};

/**
 * What has to stand beside the wording of a line when `factor` times the recipe is cooked: the amount, or how
 * many times the written one it is, where the app is not sure which amount that is.
 */
export function amountFor({ amount, isAsWritten, hasAmount }: WrittenLine, factor: number): { amount: Amount | null; times: number | null } {
  if (!amount) return { amount: null, times: hasAmount && factor !== 1 ? factor : null };
  if (factor === 1) return { amount: isAsWritten ? null : amount, times: null };
  return { amount: scaleAmount(amount, factor), times: null };
}

/** Whole grams for each share of a dish. Together they are exactly what is on the scale. */
export const divideWeight = (grams: number, shares: number[]): number[] => apportion(shares, WHOLE, grams);

const NUMBER = String.raw`(?:\d{1,4}(?:[.,]\d{1,2})?(?: ?[½¼¾⅓⅔])?|[½¼¾⅓⅔])`;
const NO_FOOD = String.raw`°|%|grad|degree|min|std|stunde|hour|hora|sek|sec|seg|tag|day|día|cm|mm|mal(?!\p{L})|times|veces|watt`;
/** Times, temperatures and lengths, which stay the same however much is cooked. */
const FIXED = new RegExp(
  String.raw`(?:stufe|gas mark|level|nivel) \d{1,2}|(?<!\d)${NUMBER}(?: ?(?:[-–]|bis|oder|to|or|a|o) ?${NUMBER})? ?(?:${NO_FOOD})`,
  "giu",
);

/** Whether a step names an amount, which is then the one for the servings of the recipe. */
export const mentionsAmounts = (step: string): boolean => /[\d½¼¾⅓⅔]/.test(step.replace(FIXED, ""));
