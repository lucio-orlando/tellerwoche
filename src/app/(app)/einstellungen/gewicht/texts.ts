import { dateOf } from "@/domain/dates";
import type { I18n } from "@/i18n/client";
import { fill, formatDate, formatNumber } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";

/** In kilos with one decimal, as scales show it. */
export const kilos = (grams: number, locale: Locale): string =>
  formatNumber(grams / 1000, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Such as "Sa., 26. Dezember", and with the year if that is not the current one. */
export const dayText = (day: string, today: string, locale: Locale): string =>
  formatDate(dateOf(day), locale, {
    weekday: "short", day: "numeric", month: "long", ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  });

/** In grams, but as they are shown: 40 g are none. */
export function changeText(grams: number, { t, locale }: I18n): string {
  const amount = kilos(Math.abs(grams), locale);
  if (amount === kilos(0, locale)) return t.weight.same;
  return fill(grams < 0 ? t.weight.less : t.weight.more, { amount });
}
