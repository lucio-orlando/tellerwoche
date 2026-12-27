"use client";

import { dateOf } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import { formatDate, formatShortDay } from "@/i18n/format";
import { dayProps } from "./day";

type DayTagProps = {
  date: string;
  today: string;
  /** Where the same day of the week is there twice. */
  withDate?: boolean;
};

/** Names a day in its colours, such as "Mo", or "Mo 18". Browsers may write dates differently from the server. */
export function DayTag({ date, today, withDate }: DayTagProps) {
  const { locale } = useI18n();
  const day = dateOf(date);
  return (
    <span {...dayProps(date, today)} className="inline-block shrink-0 rounded-tag bg-day px-1.5 py-0.5 text-tag font-bold whitespace-nowrap text-on-day forced-colors:border">
      <span aria-hidden="true" suppressHydrationWarning>
        {formatShortDay(day, locale)}
        {withDate && ` ${formatDate(day, locale, { day: "numeric" })}`}
      </span>
      <span suppressHydrationWarning className="sr-only">
        {formatDate(day, locale, { weekday: "long", ...(withDate && { day: "numeric", month: "long" }) })}
      </span>
    </span>
  );
}
