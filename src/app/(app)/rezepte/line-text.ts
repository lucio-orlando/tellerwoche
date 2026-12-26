import { amountText } from "@/i18n/amount";
import type { I18n } from "@/i18n/client";
import { fill, formatNumber } from "@/i18n/format";
import type { IngredientView } from "@/server/recipes";

/** Whether a person still has something to do here: choose, confirm or weigh. */
export const isOpen = ({ status, uncertain, isMissing }: IngredientView): boolean =>
  status === "unresolved" || uncertain || isMissing;

/** What the app makes of a line, in a few words. */
export function lineText({ status, foodName, quantity, unit, grams, isMissing }: IngredientView, i18n: I18n): string {
  const { t } = i18n;
  if (status === "ignored") return t.review.ignored;
  if (status === "unresolved") return t.review.unresolved;
  const food = foodName ?? "";
  if (status === "to_taste") return [food, t.review.noAmountText].filter(Boolean).join(" · ");
  if (isMissing) return fill(t.review.weightMissing, { food });
  const isWeight = unit === "g" || unit === "kg";
  return [food, quantity && !isWeight && amountText(quantity, unit, i18n), grams !== null && gramsText(grams, i18n)]
    .filter(Boolean)
    .join(" · ");
}

/** Whole grams, but not 0 for a pinch. */
export const gramsText = (grams: number, { t, locale }: I18n): string =>
  fill(t.nutrition.grams, { amount: formatNumber(grams, locale, { maximumFractionDigits: grams < 10 ? 1 : 0 }) });
