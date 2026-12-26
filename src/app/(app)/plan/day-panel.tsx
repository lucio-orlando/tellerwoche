"use client";

import { Plus } from "lucide-react";
import { type Ref, useId } from "react";
import type { Slot } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { DayTotals } from "./day-totals";
import { MealRow } from "./meal-row";
import { addButtonId, usePlanner } from "./planner";
import { type Day, isPlanned, type WeekData } from "./week-data";

type DayPanelProps = {
  day: Day;
  /** Those in use this week. In the columns, each has a row across all days. */
  slots: Slot[];
  week: WeekData;
  ref?: Ref<HTMLElement>;
};

/** A new meal is most likely a dinner. */
const LIKELY: Slot[] = ["abendessen", "mittagessen", "fruehstueck", "snack"];

/**
 * One day as a piece of enamel. Its upper edge is the segment of this day on the plate: thick once something
 * is planned, and yellow today.
 */
export function DayPanel({ day: { date, name, short, long, number, meals, totals }, slots, week, ref }: DayPanelProps) {
  const { t } = useI18n();
  const { open } = usePlanner();
  const id = useId();
  const isToday = date === week.today;
  const isPast = date < week.today;
  const add = () => open({ date, slot: LIKELY.find((slot) => !meals.some((meal) => meal.slot === slot)) ?? "snack" });
  const look = isPast || meals.length === 0 ? "border-outline/50" : "border-rim bg-surface";
  return (
    <section
      ref={ref}
      aria-labelledby={id}
      className={`min-w-0 scroll-mt-24 overflow-hidden rounded-card border-2 week:row-span-full week:grid week:grid-rows-subgrid week:rounded-control ${look} ${isPlanned({ meals }) ? "border-t-8" : "week:mt-1.5"} ${isToday ? "border-t-yolk" : ""}`}
    >
      <div className="flex items-center justify-between gap-1 pr-1.5 pl-4 week:pr-0 week:pl-2">
        <h2 id={id} className="flex min-w-0 flex-wrap items-baseline gap-x-2 py-2 text-lg leading-6 week:gap-x-1.5 week:text-base">
          <span className="week:hidden">{isToday ? t.week.today : <span className="inline-block first-letter:uppercase">{name}</span>}</span>
          <span className="text-base font-normal text-muted [font-stretch:100%] week:hidden">
            {isToday && `${name}, `}
            {long}
          </span>
          <span className="hidden first-letter:uppercase week:block">{short}</span>
          <span className={`hidden week:block ${isToday ? "rounded-full bg-yolk px-1.5 text-on-yolk" : ""}`}>{number}</span>
        </h2>
        <button
          type="button"
          id={addButtonId(date)}
          onClick={add}
          aria-label={fill(t.week.add, { day: name })}
          className="grid size-11 shrink-0 place-items-center rounded-control text-enamel -outline-offset-4 hover:bg-enamel-soft"
        >
          <Plus className="size-6 week:size-5" aria-hidden="true" />
        </button>
      </div>
      {slots.map((slot) => {
        const ofSlot = meals.filter((meal) => meal.slot === slot);
        return ofSlot.length > 0 ? (
          <ul key={slot} className="min-w-0 divide-y-2 divide-ground border-t-2 border-ground">
            {ofSlot.map((meal) => (
              <MealRow key={meal.id} meal={meal} week={week} isPast={isPast} />
            ))}
          </ul>
        ) : (
          <div key={slot} className="hidden week:block" />
        );
      })}
      <div className="hidden week:block" />
      {totals.length > 0 ? <DayTotals totals={totals} week={week} isPast={isPast} /> : <div className="hidden week:block" />}
    </section>
  );
}

