import { type Amount, isSameAmount, readLine } from "@/domain/ingredient-line";
import { amountText } from "@/i18n/amount";
import type { I18n } from "@/i18n/client";
import type { IngredientView } from "@/server/recipes";
import { gramsText } from "./line-text";

type Line = Pick<IngredientView, "originalLine" | "quantity" | "unit" | "grams">;

/**
 * What to put beside the wording of a line that is settled: its weight, unless that stands in the line already, and
 * the amount as well, if a person has corrected it. Null if the wording says it all.
 */
export function addedAmount({ originalLine, quantity, unit, grams }: Line, i18n: I18n): string | null {
  if (!quantity || grams === null) return null;
  const written = readLine(originalLine).amounts;
  const isWritten = (amount: Amount) => written.some((other) => isSameAmount(other, amount));
  const isWeight = unit === "g" || unit === "kg";
  if (isWritten(isWeight ? { quantity, unit } : { quantity: { min: grams, max: grams }, unit: "g" })) return null;
  const corrected = !isWeight && !isWritten({ quantity, unit }) && amountText(quantity, unit, i18n);
  return [corrected, gramsText(grams, i18n)].filter(Boolean).join(" · ");
}
