import { dateOf, daysOf, todayInZurich } from "@/domain/dates";
import { displayAmount, displayRoughly } from "@/domain/display";
import type { Portion } from "@/domain/units";
import type { I18n } from "@/i18n/client";
import { fill, formatDate, plural } from "@/i18n/format";
import type { ListItem, ListMeal } from "@/server/shopping";
import type { Row } from "./rows";

export const NO_BREAK = "\u00a0";

/** Such as "Sonntag, 3. Januar". In two parts, as browsers and the server put them together differently. */
export function dayText(day: string, { locale }: I18n): string {
  const date = formatDate(dateOf(day), locale, { day: "numeric", month: "long" });
  return `${weekday(day, locale)}, ${date.replaceAll(" ", NO_BREAK)}`;
}

const weekday = (day: string, locale: I18n["locale"]) => formatDate(dateOf(day), locale, { weekday: "long" });

export function amountText(grams: number, portions: readonly Portion[], i18n: I18n): string {
  // A narrow line may only end before the weight in brackets.
  return displayAmount(grams, portions, languageOf(i18n)).replaceAll(/ (?!\()/g, NO_BREAK);
}

const languageOf = ({ t, locale }: I18n) => {
  const { one, other } = t.units.stueck;
  return { locale, piece: { one: `{count} ${one}`, other: `{count} ${other}` } };
};

export const occasionText = ({ title, date }: ListMeal, { t, locale }: I18n) =>
  fill(t.shopping.occasion, { title, day: weekday(date, locale) });

/** The first meal by name, and how many more there are. Empty without any. */
export function occasionsText(meals: readonly ListMeal[], i18n: I18n): string {
  const [first, ...more] = meals;
  if (!first) return "";
  const named = occasionText(first, i18n);
  return more.length === 0 ? named : fill(plural(i18n.t.shopping.moreOccasions, more.length, i18n.locale), { first: named });
}

/** What an open item is for, and how much of it if the item itself has no amount. Empty without any meal. */
export function purposeText({ plannedGrams, portions }: Row, meals: readonly ListMeal[], i18n: I18n): string {
  const occasions = occasionsText(meals, i18n);
  if (!occasions || plannedGrams === null) return occasions;
  const { about, amountFor } = i18n.t.shopping;
  const amount = displayRoughly(plannedGrams, portions, { ...languageOf(i18n), about }).replaceAll(" ", NO_BREAK);
  return fill(amountFor, { amount, occasions });
}

/** Why something is on the list that no meal needs. */
export function reasonText({ origin, mealIds, atHome }: Row, { t }: I18n): string {
  if (origin === "manual" || mealIds.length > 0) return "";
  return atHome?.state === "low" ? t.shopping.low : t.shopping.restock;
}

/** Something was there, but nobody has looked for too long. Empty if nothing speaks for looking. */
export function doubtText({ atHome }: Row, { t, locale }: I18n): string {
  if (!atHome || !mayBeThere(atHome)) return "";
  const days = daysOf(todayInZurich(new Date(atHome.confirmedAt!)), todayInZurich()).length - 1;
  return plural(t.shopping.doubt, days, locale);
}

export const mayBeThere = ({ doubtful, confirmedAt, grams, state }: NonNullable<ListItem["atHome"]>) =>
  doubtful && confirmedAt !== null && (grams >= 1 || state === "have" || state === "low");

/** Who has settled it and when: the time today, and later only the day. */
export function settledText({ state, settled }: Pick<Row, "state" | "settled">, { t, locale }: I18n): string {
  if (!settled) return "";
  const at = new Date(settled.at);
  const day = todayInZurich(at);
  const when = day === todayInZurich() ? formatDate(at, locale, { hour: "2-digit", minute: "2-digit" }) : weekday(day, locale);
  const { boughtBy, boughtAt, haveBy, haveAt } = t.shopping;
  if (settled.by === null) return fill(state === "have" ? haveAt : boughtAt, { when });
  return fill(state === "have" ? haveBy : boughtBy, { name: settled.by, when });
}
