import { type Amount, isSameAmount, readLine } from "@/domain/ingredient-line";
import { GRAMS } from "@/domain/units";
import { amountText } from "@/i18n/amount";
import type { I18n } from "@/i18n/client";
import type { IngredientView } from "@/server/recipes";
import { gramsText } from "./line-text";

type Line = Pick<IngredientView, "originalLine" | "quantity" | "unit" | "grams">;

/**
 * What to put beside the wording of a line that is settled: its weight, unless the line leaves no doubt about it, and
 * the amount as well, if a person has corrected it. Null if the wording says it all.
 */
export function addedAmount({ originalLine, quantity, unit, grams }: Line, i18n: I18n): string | null {
  if (!quantity || grams === null) return null;
  const { amounts, isClear } = readLine(originalLine);
  const isWritten = (amount: Amount) => amounts.some((other) => isSameAmount(other, amount));
  const isWeight = unit === "g" || unit === "kg";
  const weight: Amount = isWeight ? { quantity, unit } : { quantity: { min: grams, max: grams }, unit: "g" };
  if (isClear && isWritten(weight) && amounts.every((other) => isAlike(other, weight))) return null;
  const corrected = !isWeight && !isWritten({ quantity, unit }) && amountText(quantity, unit, i18n);
  return [corrected, gramsText(grams, i18n)].filter(Boolean).join(" · ");
}

/** Whether two weights are the same but for rounding, such as 1 lb and 450 g. What is no weight contradicts none. */
function isAlike(a: Amount, b: Amount): boolean {
  const [one, other] = [gramsOf(a), gramsOf(b)];
  return one === null || other === null || Math.abs(one / other - 1) < 0.06;
}

const gramsOf = ({ quantity, unit }: Amount) => (quantity && unit && GRAMS[unit] ? quantity.max * GRAMS[unit] : null);
