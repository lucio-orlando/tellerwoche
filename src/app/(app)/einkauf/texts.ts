import { dateOf, daysOf, todayInZurich } from "@/domain/dates";
import { displayAmount, displayRoughly } from "@/domain/display";
import { isGone } from "@/domain/stock";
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

/** `title` is null if the meal is only the food itself. `more` counts the meals after the first one. */
export type WhatFor = { day: string; fullDay: string; title: string | null; more: number };

/** What a line is for, in parts, as only the title may be cut off. Null without any meal. */
export function whatForOf({ text }: Pick<Row, "text">, meals: readonly ListMeal[], { locale }: I18n): WhatFor | null {
  const [first, ...more] = meals;
  if (!first) return null;
  const day = formatDate(dateOf(first.date), locale, { weekday: "short" }).replace(".", "");
  return { day, fullDay: weekday(first.date, locale), title: first.title === text ? null : first.title, more: more.length };
}

/** How much the plan needs of a food that is only there or not. A tick books no amount of it. */
export function plannedText({ plannedGrams, portions }: Row, i18n: I18n): string | null {
  if (plannedGrams === null) return null;
  return fill(i18n.t.stock.about, { amount: roughText(plannedGrams, portions, i18n) });
}

/** Only the pieces, or else only the weight. */
export const roughText = (grams: number, portions: readonly Portion[], i18n: I18n): string =>
  displayRoughly(grams, portions, languageOf(i18n)).replaceAll(" ", NO_BREAK);

/** Why something is on the list that no meal needs. */
export function reasonText({ origin, mealIds, atHome }: Row, { t }: I18n): string {
  if (origin === "manual" || mealIds.length > 0) return "";
  return atHome?.state === "low" ? t.shopping.low : t.shopping.restock;
}

/**
 * What may still be there, for the sheet: how much, when somebody has last seen it, and whether it was used since.
 * Null if nothing speaks for looking.
 */
export function doubtText({ atHome, portions }: Row, i18n: I18n): string | null {
  if (!atHome || !mayBeThere(atHome)) return null;
  const { doubtAtHome, someAtHome, lastSeen, lastSeenToday, lastSeenYesterday, usedSince } = i18n.t.shopping;
  const what = atHome.state === null ? fill(doubtAtHome, { amount: amountText(atHome.grams, portions, i18n) }) : someAtHome;
  const days = daysOf(todayInZurich(new Date(atHome.confirmedAt!)), todayInZurich()).length - 1;
  const seen = days < 1 ? lastSeenToday : days === 1 ? lastSeenYesterday : plural(lastSeen, days, i18n.locale);
  return [what, seen, atHome.isUsed && usedSince].filter(Boolean).join(" ");
}

/** Something was there, but nobody has looked for too long. */
export const mayBeThere = (atHome: NonNullable<ListItem["atHome"]>) =>
  atHome.doubtful && atHome.confirmedAt !== null && !isGone(atHome);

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
