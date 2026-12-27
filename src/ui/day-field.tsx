"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Fragment, useState } from "react";
import { addDays, dateOf, daysOf, mondayOf } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import { formatDate, formatDays, formatShortDay } from "@/i18n/format";
import { ChoiceTile } from "./choice-tile";
import { IconButton } from "./icon-button";

type DayFieldProps = {
  date: string;
  today: string;
  isPossible: (date: string) => boolean;
  /** The days that are marked as planned. */
  planned?: string[];
  /** The chosen day is the last one of many that begin today, so all of them have their colours. */
  isRange?: boolean;
  onChange: (date: string) => void;
};

/** Between two dates that `formatDays` writes with a month each. */
const DASH = " – ";

/**
 * A day of the week in view. The arrows lead to other weeks, so that nothing has to be dragged. It has to
 * stand in a container, whose width it goes by. Browsers may write dates differently from the server.
 */
export function DayField({ date: chosen, today, isPossible, planned = [], isRange = false, onChange }: DayFieldProps) {
  const { t, locale } = useI18n();
  const [monday, setMonday] = useState(mondayOf(chosen));
  const move = (days: number) => setMonday(addDays(monday, days));
  const sunday = addDays(monday, 6);
  return (
    <fieldset>
      <legend className="sr-only">{t.plan.day}</legend>
      {/* With large text on a small phone, the days of the week in view stand below the arrows. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <IconButton look="quiet" label={t.plan.earlierDays} icon={ChevronLeft} onClick={() => move(-7)} />
        <p aria-live="polite" suppressHydrationWarning className="min-w-0 flex-1 text-center font-semibold @max-[13rem]:order-last @max-[13rem]:basis-full">
          {/* Each of two dates stays whole where it fits. */}
          {formatDays(dateOf(monday), dateOf(sunday), locale, "long").split(DASH).map((date, index) => (
            <Fragment key={date}>
              {index > 0 && DASH}
              <span suppressHydrationWarning className="inline-block">
                {date}
              </span>
            </Fragment>
          ))}
        </p>
        <IconButton look="quiet" label={t.plan.laterDays} icon={ChevronRight} onClick={() => move(7)} />
      </div>
      {/* The ring of the chosen day lies above its neighbours, but above nothing else. */}
      <div className="isolate grid grid-cols-4 gap-1.5 @min-[20rem]:grid-cols-7">
        {daysOf(monday, sunday).map((date) => {
          const isFilled = date === chosen || (isRange && date >= today && date <= chosen);
          const isPlanned = planned.includes(date);
          return (
            <ChoiceTile
              key={date}
              name="date"
              day={{ date, today }}
              isChecked={date === chosen}
              isDisabled={!isPossible(date)}
              isFilled={isFilled}
              onChoose={() => onChange(date)}
            >
              <span suppressHydrationWarning className="sr-only">
                {formatDate(dateOf(date), locale, { weekday: "long", day: "numeric", month: "long" })}
                {isPlanned && `, ${t.plan.planned}`}
              </span>
              <span aria-hidden="true" suppressHydrationWarning className="text-sm font-bold">
                {formatShortDay(dateOf(date), locale)}
              </span>
              {/* Where the days begin today, that one needs no mark. */}
              <span
                aria-hidden="true"
                className={`rounded-full px-1.5 font-medium whitespace-nowrap ${date !== today || isRange ? "" : isFilled ? "bg-on-day text-day" : "bg-ink text-ground"}`}
              >
                {formatDate(dateOf(date), locale, { day: "numeric" })}
              </span>
              {/* All border, as systems with colours of their own take backgrounds away. */}
              <span aria-hidden="true" className={`mt-1 rounded-full border-3 border-current ${isPlanned ? "" : "invisible"}`} />
            </ChoiceTile>
          );
        })}
      </div>
    </fieldset>
  );
}
