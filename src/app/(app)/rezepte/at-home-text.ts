import type { AtHome } from "@/domain/at-home";
import type { I18n } from "@/i18n/client";
import { fill, formatList, plural } from "@/i18n/format";

/** `summary` is null if too little is there to say so. `gaps` is what is missing or unclear, and may be empty. */
export function atHomeText({ missing, unclear, isSure, isNearlyAll }: AtHome, { t, locale }: I18n): { summary: string | null; gaps: string } {
  const { all, nearlyAll, probablyAll, probablyNearlyAll } = t.suggestions;
  const isAll = missing.length + unclear === 0;
  const summary = isSure ? (isAll ? all : nearlyAll) : isAll ? probablyAll : probablyNearlyAll;
  const names = [...new Set(missing.map(inShort))];
  const gaps = [
    names.length > 0 && fill(plural(t.suggestions.missing, names.length, locale), { foods: formatList(names, locale) }),
    unclear > 0 && plural(t.suggestions.unclear, unclear, locale),
  ];
  return { summary: isNearlyAll ? summary : null, gaps: gaps.filter(Boolean).join(" · ") };
}

/** "Rahm, Durchschnitt" is how the source of the values calls it, and nobody else does. */
const inShort = (food: string) => food.split(/,| \(/)[0]!;
