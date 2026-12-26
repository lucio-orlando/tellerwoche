import type { AtHome } from "@/domain/at-home";
import type { I18n } from "@/i18n/client";
import { fill, formatList, plural } from "@/i18n/format";
import type { RecipesByStock } from "@/server/suggestions";

/** `summary` is null if too little is there to say so. `gaps` is what is missing or unclear, and may be empty. */
export function atHomeText({ missing, unclear, isSure, isNearlyAll }: AtHome, { t, locale }: I18n): { summary: string | null; gaps: string } {
  const { all, nearlyAll, probablyAll, probablyNearlyAll } = t.suggestions;
  const isAll = missing.length + unclear === 0;
  const summary = isSure ? (isAll ? all : nearlyAll) : isAll ? probablyAll : probablyNearlyAll;
  const gaps = [
    missing.length > 0 && fill(plural(t.suggestions.missing, missing.length, locale), { foods: formatList(missing, locale) }),
    unclear > 0 && plural(t.suggestions.unclear, unclear, locale),
  ];
  return { summary: isNearlyAll ? summary : null, gaps: gaps.filter(Boolean).join(" · ") };
}

/** Which recipes the filter leaves out, and why. Empty if there are none. */
export function leftOutText({ withoutServings, withoutStock, unclear }: RecipesByStock["leftOut"], { t, locale }: I18n): string {
  const groups = [
    withoutServings > 0 && plural(t.recipes.withoutServings, withoutServings, locale),
    withoutStock + unclear > 0 && plural(t.recipes.notSurelyEnough, withoutStock + unclear, locale),
  ].filter((group) => group !== false);
  return groups.length > 0 ? fill(t.recipes.leftOut, { recipes: formatList(groups, locale) }) : "";
}
