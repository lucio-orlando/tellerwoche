"use client";

import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import { DayTag } from "@/ui/day-tag";

/** What all tags on the list have in common. */
export type TagLook = { today: string; withDate: boolean };

const MAX_DAYS = 3;

/** The days that a line is needed for, right after its name. The tags break like words, so that a long name keeps its room. */
export function RowDays({ days, today, withDate }: TagLook & { days: string[] }) {
  const { t, locale } = useI18n();
  if (days.length === 0) return null;
  const shown = days.length > MAX_DAYS ? days.slice(0, MAX_DAYS - 1) : days;
  const more = days.length - shown.length;
  return (
    <>
      {/* Only a real space is gone where the line breaks. */}
      <span className="[word-spacing:0.3em]"> </span>
      <span className="*:align-[0.14em]">
        {shown.map((date) => (
          <span key={date}>
            <DayTag date={date} today={today} withDate={withDate} />{" "}
          </span>
        ))}
        {more > 0 && (
          <span className="text-tag font-bold text-muted">
            <span aria-hidden="true">+{more}</span>
            <span className="sr-only">{plural(t.shopping.moreDays, more, locale)}</span>
          </span>
        )}
      </span>
    </>
  );
}
