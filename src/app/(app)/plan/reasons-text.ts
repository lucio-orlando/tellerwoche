import type { Reason } from "@/domain/suggestions";
import type { I18n } from "@/i18n/client";
import { fill, formatList } from "@/i18n/format";
import { atHomeText } from "../rezepte/at-home-text";
import type { Person } from "./week-data";

type Company = { people: Pick<Person, "id" | "name">[]; eaters: string[]; viewerId: string };

/** Why a recipe stands out, and what it still lacks. */
export function reasonsText(reasons: Reason[], company: Company, i18n: I18n): { reasons: string; gaps: string } {
  const atHome = reasons.find((reason) => reason.kind === "atHome");
  return {
    reasons: reasons.map((reason) => reasonText(reason, company, i18n)).join(" · "),
    gaps: atHome ? atHomeText(atHome.atHome, i18n).gaps : "",
  };
}

function reasonText(reason: Reason, { people, eaters, viewerId }: Company, i18n: I18n): string {
  const { t, locale } = i18n;
  if (reason.kind === "atHome") return atHomeText(reason.atHome, i18n).summary ?? "";
  if (reason.kind === "longAgo") return t.suggestions.longAgo;
  const { personIds } = reason;
  if (personIds.length === 1 && personIds[0] === viewerId) return t.suggestions.yourDay;
  // Whoever is not named has no goals, or hides them. Nobody has looked at their day.
  if (personIds.length > 1 && personIds.length === eaters.length) return t.suggestions.day;
  const names = people.filter(({ id }) => personIds.includes(id)).map(({ name }) => name);
  return fill(t.suggestions.dayOf, { names: formatList(names, locale) });
}
