"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { addDays, daysOf, mondayOf } from "@/domain/dates";
import { isPlannable, SLOTS } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { formatDate, formatDays } from "@/i18n/format";
import type { When } from "./draft";
import { dateOf } from "./week-data";

type FieldProps = { when: When; onChange: (when: When) => void };

/** One of the four meals of a day. */
export function SlotField({ when, onChange }: FieldProps) {
  const { t } = useI18n();
  return (
    <fieldset>
      <legend className="sr-only">{t.plan.slot}</legend>
      <div className="grid grid-cols-2 gap-1.5 @min-[22rem]:grid-cols-4">
        {SLOTS.map((slot) => (
          <Choice key={slot} name="slot" isChecked={slot === when.slot} onChoose={() => onChange({ ...when, slot })}>
            <span className="text-sm font-semibold [font-stretch:80%]">{t.slots[slot]}</span>
          </Choice>
        ))}
      </div>
    </fieldset>
  );
}

/** A day of the week in view. The arrows lead to other weeks, so that nothing has to be dragged. */
export function DayField({ when, today, onChange }: FieldProps & { today: string }) {
  const { t, locale } = useI18n();
  const [monday, setMonday] = useState(mondayOf(when.date));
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
        <p aria-live="polite" className="text-center font-medium">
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
            <Choice key={date} name="date" isChecked={date === when.date} isDisabled={!isPlannable(date, today)} onChoose={() => onChange({ ...when, date })}>
              <span className="sr-only">{written({ weekday: "long", day: "numeric", month: "long" })}</span>
              <span aria-hidden="true" className="text-sm first-letter:uppercase [font-stretch:80%]">
                {written({ weekday: "short" }).replace(".", "")}
              </span>
              <span aria-hidden="true" className={`rounded-full px-0.5 font-semibold whitespace-nowrap @min-[22rem]:px-1.5 ${date === today ? "bg-yolk text-on-yolk" : ""}`}>
                {written({ day: "numeric" })}
              </span>
            </Choice>
          );
        })}
      </div>
    </fieldset>
  );
}

type ChoiceProps = { name: string; isChecked: boolean; isDisabled?: boolean; onChoose: () => void; children: ReactNode };

function Choice({ name, isChecked, isDisabled, onChoose, children }: ChoiceProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className="relative grid min-h-11 cursor-pointer place-content-center justify-items-center rounded-control border-2 border-outline px-0.5 py-1 outline-enamel has-checked:border-enamel has-checked:bg-enamel-soft has-focus-visible:outline-3 has-focus-visible:outline-offset-1 has-disabled:cursor-default has-disabled:border-dashed has-disabled:text-muted"
    >
      <input id={id} type="radio" name={name} checked={isChecked} disabled={isDisabled} onChange={onChoose} className="sr-only" />
      {children}
    </label>
  );
}
