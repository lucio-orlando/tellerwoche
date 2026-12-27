import { type Category, isKnown, limitOf, type Measure, type Measures } from "@/domain/strengths";
import { fill, formatNumber, plural } from "@/i18n/format";
import type { ServerI18n } from "@/server/i18n";

/** Below 10 g, a tenth makes a difference. */
const gramsText = (grams: number, { t, locale }: ServerI18n) =>
  fill(t.nutrition.grams, { amount: formatNumber(grams, locale, { maximumFractionDigits: grams < 9.95 ? 1 : 0 }) });

/** A value with the unit of its category, such as "37 %", "3.1 g" or "520 kcal". */
export function amountText(category: Category, value: number, i18n: ServerI18n): string {
  const { t, locale } = i18n;
  if (category === "fibre" || category === "produce") return gramsText(value, i18n);
  return fill(category === "kcal" ? t.goals.amounts.kcal : t.ranking.percent, { amount: formatNumber(value, locale) });
}

/** What else is in a serving, to stand beside the value. Empty if nobody knows. */
export function detailText(category: Category, measures: Measures, i18n: ServerI18n): string {
  const { t, locale } = i18n;
  const { [category]: own, protein, kcal } = measures;
  if (category === "kcal") {
    return isKnown(protein) ? fill(t.goals.amounts.protein, { amount: formatNumber(protein.grams!, locale, { maximumFractionDigits: 0 }) }) : "";
  }
  const parts = [
    // Of the vegetables, the value is this weight already.
    category !== "produce" && isKnown(own) && gramsText(own.grams!, i18n),
    isKnown(kcal) && amountText("kcal", kcal.value, i18n),
  ];
  return parts.filter((part) => part !== false).join(", ");
}

/** From where on it is a strength, such as "Proteinreich ab 20 %". */
export function limitText(category: Category, i18n: ServerI18n): string | null {
  const limit = limitOf(category);
  return limit === null || category === "kcal" ? null : fill(i18n.t.ranking.limits[category], { limit: amountText(category, limit, i18n) });
}

/** Why there is no value. */
export function gapText(measure: Measure, { t, locale }: ServerI18n): string {
  if (isKnown(measure)) return "";
  if (measure.gap === "values") return plural(t.ranking.unknown, measure.lines, locale);
  return { servings: t.recipes.noServings, ingredients: t.recipes.noIngredients, energy: t.ranking.noEnergy }[measure.gap];
}
