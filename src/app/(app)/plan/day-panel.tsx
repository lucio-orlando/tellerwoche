"use client";

import { Plus } from "lucide-react";
import { type Ref, useId } from "react";
import { isPlannable, type Slot } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { DayTotals } from "./day-totals";
import { MealRow } from "./meal-row";
import { addButtonId, usePlanner } from "./planner";
import { type Day, isPlanned, type WeekData } from "./week-data";

type DayPanelProps = {
  day: Day;
  /** The parts of the day in use this week. In the columns, each has a row across all days. */
  parts: Slot[][];
  week: WeekData;
  ref?: Ref<HTMLElement>;
};

/** A new meal is most likely a dinner. */
const LIKELY: Slot[] = ["abendessen", "mittagessen", "fruehstueck", "snack"];

/**
 * One day as a piece of enamel. Its upper edge is the segment of this day on the plate: thick once something
 * is planned, and yellow today.
 */
export function DayPanel({ day: { date, name, long, number, meals, totals }, parts, week, ref }: DayPanelProps) {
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
      className={`min-w-0 overflow-hidden rounded-card border-2 week:row-span-full week:grid week:grid-rows-subgrid week:rounded-control ${look} ${isPlanned({ meals }) ? "border-t-8" : "week:mt-1.5"} ${isToday ? "border-t-yolk" : ""}`}
    >
      <div className="flex min-h-11 items-center justify-between gap-1 pr-1.5 pl-4 week:relative week:pt-1 week:pr-0 week:pb-1.5 week:pl-2">
        <h2 id={id} className="flex min-w-0 flex-wrap items-baseline gap-x-2 py-2 text-lg leading-6 @max-[11rem]:text-base @max-[11rem]:[hyphenate-limit-chars:6_3_3] @max-[11rem]:[font-stretch:75%] week:block week:py-0 week:text-base">
          {isToday && <span className="week:hidden">{t.week.today}</span>}
          <span className={isToday ? "hidden first-letter:uppercase week:block" : "inline-block first-letter:uppercase week:block"}>{name}</span>
          <span className="text-base font-normal text-muted [font-stretch:100%] @max-[11rem]:[font-stretch:75%] week:hidden">
            {isToday && `${name}, `}
            {long}
          </span>
          <span className={`hidden w-fit week:block ${isToday ? "rounded-full bg-yolk px-1.5 text-on-yolk" : ""}`}>{number}</span>
        </h2>
        {isPlannable(date, week.today) && (
          <button
            type="button"
            id={addButtonId(date)}
            onClick={add}
            aria-label={fill(t.week.add, { day: name })}
            className="grid size-11 shrink-0 place-items-center rounded-control text-enamel -outline-offset-4 hover:bg-enamel-soft week:absolute week:right-0 week:bottom-0 week:place-content-end week:p-2"
          >
            <Plus className="size-6 week:size-5" aria-hidden="true" />
          </button>
        )}
      </div>
      {parts.map((slots) => {
        const ofPart = slots.flatMap((slot) => meals.filter((meal) => meal.slot === slot));
        return ofPart.length > 0 ? (
          <ul key={slots[0]} className="min-w-0 divide-y-2 divide-ground border-t-2 border-ground">
            {ofPart.map((meal) => (
              <MealRow key={meal.id} meal={meal} week={week} isPast={isPast} />
            ))}
          </ul>
        ) : (
          <div key={slots[0]} className="hidden week:block" />
        );
      })}
      <div className="hidden week:block" />
      {totals.length > 0 ? <DayTotals totals={totals} week={week} isPast={isPast} /> : <div className="hidden week:block" />}
    </section>
  );
}
