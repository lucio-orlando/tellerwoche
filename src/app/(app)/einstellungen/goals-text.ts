import { NUTRIENTS } from "@/domain/nutrition";
import type { I18n } from "@/i18n/client";
import { fill, formatNumber } from "@/i18n/format";
import type { Goals } from "@/server/person-rows";

/** Such as "2’000 kcal, 100 g Protein". */
export function goalsText(goals: Goals, { t, locale }: I18n): string {
  const amounts = NUTRIENTS.flatMap((name) => {
    const amount = goals[name];
    return amount === null ? [] : fill(t.goals.amounts[name], { amount: formatNumber(amount, locale) });
  });
  return amounts.join(", ") || t.goals.none;
}
