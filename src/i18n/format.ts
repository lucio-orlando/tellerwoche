import { TIME_ZONE } from "@/domain/dates";
import type { Locale } from "./locale";

// Plain "en" would write dates the American way.
const INTL_TAGS: Record<Locale, string> = { "de-CH": "de-CH", en: "en-GB", es: "es", fr: "fr", it: "it" };

const NUMERIC_DATE = { day: "2-digit", month: "2-digit", year: "numeric" } as const;

export function formatDate(date: Date, locale: Locale, options: Intl.DateTimeFormatOptions = NUMERIC_DATE): string {
  const text = new Intl.DateTimeFormat(INTL_TAGS[locale], { ...options, timeZone: TIME_ZONE }).format(date);
  // The number of a day stays beside its month, as in "3. Januar" and "3 de enero".
  return asSpoken(text, locale).replace(/\b\d{1,2}(?:er|\.)?( de)? (?=\p{L})/gu, (day) => day.replaceAll(" ", "\u00a0"));
}

/** The first day of a month has a number of its own in French, which no browser knows: "1er janvier". */
const asSpoken = (text: string, locale: Locale) => (locale === "fr" ? text.replace(/(?<![\d:])1(?=(?:–\d+)? \p{L})/u, "1er") : text);

/** The day of the week as it stands on its own, such as "Mo". Languages with small letters for it get a capital one. */
export function formatShortDay(date: Date, locale: Locale): string {
  const day = formatDate(date, locale, { weekday: "short" }).replace(".", "");
  return day.charAt(0).toUpperCase() + day.slice(1);
}

/** Such as "21.–27. Dezember" or "28. Dez. – 3. Jan.". Without the years, which `formatRange` adds on its own at the end of one. */
export function formatDays(from: Date, to: Date, locale: Locale, month: "long" | "short"): string {
  const options = { day: "numeric", month } as const;
  // Both days belong to the month, so a narrow line ends before it and not after the first one.
  if (from.getUTCMonth() === to.getUTCMonth()) {
    const text = new Intl.DateTimeFormat(INTL_TAGS[locale], { ...options, timeZone: TIME_ZONE }).formatRange(from, to);
    // Italian writes "01–07" here, though not for a single day.
    return asSpoken(text.replace(/\b0(?=\d\b)/g, ""), locale);
  }
  return `${formatDate(from, locale, options)} – ${formatDate(to, locale, options)}`;
}

/** Such as "Anna, Beat und Mia". */
export const formatList = (names: string[], locale: Locale): string => new Intl.ListFormat(INTL_TAGS[locale]).format(names);

/** The same in parts, for names that have a look or a language of their own. */
export const listParts = (names: string[], locale: Locale) => new Intl.ListFormat(INTL_TAGS[locale]).formatToParts(names);

export function formatNumber(value: number, locale: Locale, options?: Intl.NumberFormatOptions): string {
  // Node and browsers group Swiss numbers with different apostrophes, which React would report.
  return new Intl.NumberFormat(INTL_TAGS[locale], options).format(value).replaceAll("'", "’");
}

/** What stands between a word and what it is about: "Reis: 200 g". French has a space before it as well. */
export const colon = (locale: Locale): string => (locale === "fr" ? "\u00a0: " : ": ");
export const labelled = (label: string, text: string, locale: Locale): string => `${label}${colon(locale)}${text}`;

/** Replaces placeholders such as {name} in a message. */
export function fill(message: string, values: Record<string, string | number>): string {
  return message.replace(/\{(\w+)\}/g, (placeholder, name: string) => String(values[name] ?? placeholder));
}

type Forms = { one: string; other: string };

/** Picks the form for a number. Its {count} is still there, for a number with a look of its own. */
export const pluralForm = ({ one, other }: Forms, count: number, locale: Locale): string =>
  new Intl.PluralRules(INTL_TAGS[locale]).select(count) === "one" ? one : other;

/** Picks the form for a number and fills in {count}. */
export const plural = (forms: Forms, count: number, locale: Locale): string =>
  fill(pluralForm(forms, count, locale), { count: formatNumber(count, locale) });
