import { dateOf } from "@/domain/dates";
import type { WeightChart } from "@/domain/weight";
import type { I18n } from "@/i18n/client";
import { fill, formatDate, formatNumber, plural } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";

/** In kilos with one decimal, as scales show it. */
export const kilos = (grams: number, locale: Locale): string =>
  formatNumber(grams / 1000, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Such as "Sa., 26. Dezember", and with the year if that is not the current one. */
export const dayText = (day: string, today: string, locale: Locale): string =>
  formatDate(dateOf(day), locale, {
    weekday: "short", day: "numeric", month: "long", ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  });

/** Of `weekChange`. */
export function changeText(grams: number, { t, locale }: I18n): string {
  if (grams === 0) return t.weight.same;
  return fill(grams < 0 ? t.weight.less : t.weight.more, { amount: kilos(Math.abs(grams), locale) });
}

/** The chart from one day to another for screen readers: what was measured, and where the line starts and ends. */
export function chartText(chart: WeightChart, from: string, to: string, i18n: I18n): string {
  return `${measuredText(chart, from, to, i18n)} ${lineText(chart, i18n)}`;
}

function measuredText({ count, lowest, highest }: WeightChart, from: string, to: string, { t, locale }: I18n): string {
  const written = (day: string) => formatDate(dateOf(day), locale, { day: "numeric", month: "long", year: "numeric" });
  const isSame = count > 1 && lowest === highest;
  return fill(isSame ? t.weight.chartSame : plural(t.weight.chart, count, locale), {
    count, from: written(from), to: written(to), lowest: kilos(lowest, locale), highest: kilos(highest, locale),
  });
}

function lineText({ averages }: WeightChart, { t, locale }: I18n): string {
  if (!averages) return t.weight.chartNoLine;
  const { first, last } = averages;
  const isOneYear = first.day.slice(0, 4) === last.day.slice(0, 4);
  const written = (day: string) => formatDate(dateOf(day), locale, { day: "numeric", month: "long", ...(!isOneYear && { year: "numeric" }) });
  if (first.day === last.day) return fill(t.weight.chartPoint, { day: written(first.day), average: kilos(first.average, locale) });
  return fill(t.weight.chartLine, {
    from: written(first.day), first: kilos(first.average, locale), to: written(last.day), last: kilos(last.average, locale),
  });
}
