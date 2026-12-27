"use client";

import { dateOf } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import { formatDate, formatShortDay } from "@/i18n/format";
import { dayProps } from "@/ui/day";
import type { TagLook } from "./row-days";

type DayFilterProps = {
  /** Those with something still needed, in order. */
  days: string[];
  tags: TagLook;
  /** The only one in view, or null. */
  chosen: string | null;
  /** Null shows all. The button is the one that was pressed. */
  onChoose: (day: string | null, button: HTMLElement) => void;
};

/** Beside more of them, the hint has no room on a phone. */
const MAX_BESIDE_HINT = 4;

/** More of them move closer on a small phone, so that all seven stay in one row. */
const MAX_WITH_GAPS = 5;

/**
 * One button for each day. A tap shows only what that day needs, and a second one everything. The others lose their
 * colour meanwhile, as nothing of a day may be see-through. A date goes below its day where there is little room, so
 * that a week fits in one row.
 */
export function DayFilter({ days, tags: { today, withDate }, chosen, onChoose }: DayFilterProps) {
  const { t, locale } = useI18n();
  const width = days.length > MAX_WITH_GAPS ? AS_WIDE_AS_FITS : FULL_WIDTH;
  return (
    <div className="flex items-center gap-3">
      <div role="group" aria-label={t.shopping.onlyOneDay} className={`isolate flex flex-wrap ${width.group}`}>
        {days.map((date) => {
          const isChosen = date === chosen;
          const isColoured = isChosen || chosen === null;
          return (
            <button
              key={date}
              type="button"
              data-day-button
              aria-pressed={isChosen}
              onClick={(event) => onChoose(isChosen ? null : date, event.currentTarget)}
              {...(isColoured && dayProps(date, today))}
              className={`${BUTTON} ${width.button} ${withDate ? WITH_DATE : "min-h-11"} ${isColoured ? "bg-day text-on-day" : "bg-quiet text-ink hover:bg-line"}`}
            >
              <span aria-hidden="true" suppressHydrationWarning className={withDate ? "grid leading-5 wide:block" : ""}>
                <span>{formatShortDay(dateOf(date), locale)}</span>
                {withDate && <span className="font-medium"> {formatDate(dateOf(date), locale, { day: "numeric" })}</span>}
              </span>
              <span suppressHydrationWarning className="sr-only">
                {formatDate(dateOf(date), locale, { weekday: "long", ...(withDate && { day: "numeric", month: "long" }) })}
              </span>
            </button>
          );
        })}
      </div>
      {days.length > 1 && days.length <= MAX_BESIDE_HINT && chosen === null && (
        <p className="hidden max-w-36 flex-1 text-sm leading-4.5 text-muted max-wide:@min-[21rem]:block">{t.shopping.dayHint}</p>
      )}
    </div>
  );
}

const FULL_WIDTH = { group: "gap-1.5", button: "w-12" };
/** From 44 to 48 px, and the rest of the width goes between them. */
const AS_WIDE_AS_FITS = {
  group: "grow gap-[clamp(0.1875rem,(100cqw-19.25rem)/6,0.375rem)]",
  button: "min-w-11 max-w-12 grow basis-11",
};
/** The date below the day, and beside it on wide screens. */
const WITH_DATE = "min-h-13 whitespace-nowrap wide:min-h-11 wide:w-auto wide:max-w-none wide:grow-0 wide:basis-auto wide:px-2.5";

/** The ring of the chosen one lies above its neighbours. Forced colours need their own for it, and an edge around each. */
const BUTTON =
  "grid place-content-center rounded-day px-0.5 text-center font-bold " +
  "aria-pressed:z-1 aria-pressed:ring-3 aria-pressed:ring-ink aria-pressed:ring-offset-3 aria-pressed:ring-offset-ground aria-pressed:outline-offset-6 " +
  "forced-colors:border-2 forced-colors:aria-pressed:bg-[Highlight] forced-colors:aria-pressed:text-[HighlightText] forced-colors:aria-pressed:forced-color-adjust-none";
