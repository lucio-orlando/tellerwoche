import { TIME_ZONE } from "@/domain/dates";
import type { Locale } from "./locale";

// Plain "en" would write dates the American way.
const INTL_TAGS: Record<Locale, string> = { "de-CH": "de-CH", en: "en-GB", es: "es" };

const NUMERIC_DATE = { day: "2-digit", month: "2-digit", year: "numeric" } as const;

export function formatDate(date: Date, locale: Locale, options: Intl.DateTimeFormatOptions = NUMERIC_DATE): string {
  return new Intl.DateTimeFormat(INTL_TAGS[locale], { ...options, timeZone: TIME_ZONE }).format(date);
}

/** The day of the week as it stands on its own, such as "Mo". Languages with small letters for it get a capital one. */
export function formatShortDay(date: Date, locale: Locale): string {
  const day = formatDate(date, locale, { weekday: "short" }).replace(".", "");
  return day.charAt(0).toUpperCase() + day.slice(1);
}

/** Such as "21.–27. Dezember" or "28. Dez. – 3. Jan.". Without the years, which `formatRange` adds on its own at the end of one. */
export function formatDays(from: Date, to: Date, locale: Locale, month: "long" | "short"): string {
  const format = new Intl.DateTimeFormat(INTL_TAGS[locale], { day: "numeric", month, timeZone: TIME_ZONE });
  const isOneMonth = from.getUTCMonth() === to.getUTCMonth();
  return isOneMonth ? format.formatRange(from, to) : `${format.format(from)} – ${format.format(to)}`;
}

/** Such as "Anna, Beat und Mia". */
export const formatList = (names: string[], locale: Locale): string => new Intl.ListFormat(INTL_TAGS[locale]).format(names);

export function formatNumber(value: number, locale: Locale, options?: Intl.NumberFormatOptions): string {
  // Node and browsers group Swiss numbers with different apostrophes, which React would report.
  return new Intl.NumberFormat(INTL_TAGS[locale], options).format(value).replaceAll("'", "’");
}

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
