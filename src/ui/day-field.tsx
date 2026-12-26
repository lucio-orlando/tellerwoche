"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { addDays, dateOf, daysOf, mondayOf } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import { formatDate, formatDays } from "@/i18n/format";
import { ChoiceTile } from "./choice-tile";

type DayFieldProps = {
  date: string;
  today: string;
  isPossible: (date: string) => boolean;
  /** The days that are marked as planned. */
  planned?: string[];
  onChange: (date: string) => void;
};

/**
 * A day of the week in view. The arrows lead to other weeks, so that nothing has to be dragged. It has to
 * stand in a container, whose width it goes by. Browsers may write dates differently from the server.
 */
export function DayField({ date: chosen, today, isPossible, planned = [], onChange }: DayFieldProps) {
  const { t, locale } = useI18n();
  const [monday, setMonday] = useState(mondayOf(chosen));
  const move = (days: number) => setMonday(addDays(monday, days));
  const sunday = addDays(monday, 6);
  const arrow = "grid size-11 shrink-0 place-items-center rounded-control text-enamel hover:bg-enamel-soft";
  return (
    <fieldset>
      <legend className="sr-only">{t.plan.day}</legend>
      <div className="mb-1 flex items-center justify-between">
        <button type="button" onClick={() => move(-7)} aria-label={t.plan.earlierDays} className={arrow}>
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <p aria-live="polite" suppressHydrationWarning className="text-center font-medium">
          {formatDays(dateOf(monday), dateOf(sunday), locale, "long")}
        </p>
        <button type="button" onClick={() => move(7)} aria-label={t.plan.laterDays} className={arrow}>
          <ChevronRight className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1.5 @min-[20rem]:grid-cols-7">
        {daysOf(monday, sunday).map((date) => {
          const written = (options: Intl.DateTimeFormatOptions) => formatDate(dateOf(date), locale, options);
          return (
            <ChoiceTile
              key={date}
              name="date"
              isChecked={date === chosen}
              isDisabled={!isPossible(date)}
              isPlanned={planned.includes(date)}
              onChoose={() => onChange(date)}
            >
              <span suppressHydrationWarning className="sr-only">
                {written({ weekday: "long", day: "numeric", month: "long" })}
                {planned.includes(date) && `, ${t.plan.planned}`}
              </span>
              <span aria-hidden="true" suppressHydrationWarning className="text-sm first-letter:uppercase [font-stretch:80%]">
                {written({ weekday: "short" }).replace(".", "")}
              </span>
              <span aria-hidden="true" className={`rounded-full px-0.5 font-semibold whitespace-nowrap @min-[22rem]:px-1.5 ${date === today ? "bg-yolk text-on-yolk" : ""}`}>
                {written({ day: "numeric" })}
              </span>
            </ChoiceTile>
          );
        })}
      </div>
    </fieldset>
  );
}

