"use client";

import { Check, Plus } from "lucide-react";
import { type Ref, useId } from "react";
import { dateOf } from "@/domain/dates";
import { isPlannable } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { formatShortDay } from "@/i18n/format";
import { dayProps } from "@/ui/day";
import { DishPlate } from "@/ui/dish-plate";
import { DayPanel } from "./day-panel";
import { mainDishOf } from "./main-dish";
import { hasPlate, imageOf } from "./meal-row";
import { besideMainText } from "./texts";
import { useAddMeal } from "./use-add-meal";
import type { Day, Meal, WeekData } from "./week-data";

type DayBandProps = {
  day: Day;
  week: WeekData;
  /** Without `onToggle` there is nothing to open. */
  onToggle?: () => void;
  isOpen: boolean;
  /** Takes its part of the room that is left. */
  isRoomy: boolean;
  ref: Ref<HTMLElement> | undefined;
};

/**
 * One day in its colour. On a phone it is a band from edge to edge, which is closed or open, and from 64rem on a column
 * that always shows everything.
 */
export function DayBand({ day, week, onToggle, isOpen, isRoomy, ref }: DayBandProps) {
  const id = useId();
  const { date, meals } = day;
  const isToday = date === week.today;
  const isPast = date < week.today;
  const isFree = !isPast && meals.length === 0 && isPlannable(date, week.today);
  const main = mainDishOf(meals);
  const name = <DayName day={day} isToday={isToday} isOpen={isOpen} />;
  return (
    <section
      ref={ref}
      aria-labelledby={id}
      {...dayProps(date, week.today)}
      className={`@container relative flex shrink-0 flex-col overflow-clip bg-day text-on-day transition-[flex-grow] duration-200 max-wide:scroll-mb-[calc(4rem+env(safe-area-inset-bottom))] wide:max-week:last:pb-safe-0 forced-colors:border-t week:forced-colors:border-l ${isRoomy ? "grow" : ""} ${isToday ? "week:flex-2 min-[72rem]:flex-[2.4] min-[80rem]:flex-[2.8]" : "week:flex-1"}`}
    >
      <div
        className={`relative flex pr-safe-5 pl-safe-5 week:min-h-0 week:grow-0 week:pt-5.5 week:pb-4.5 ${isOpen ? "min-h-11 items-center pt-1.5" : `grow items-center gap-1 py-1.5 @max-[16rem]:flex-wrap ${isPast ? "min-h-11" : "min-h-14"}`} ${isToday ? "week:px-7" : "week:px-4"}`}
      >
        <h2 id={id} className={`text-base tracking-normal week:w-full week:shrink week:text-row ${isOpen ? "" : "shrink-0"}`}>
          {onToggle && (
            <button
              type="button"
              aria-expanded={isOpen}
              aria-describedby={isOpen || !main ? undefined : `${id}-line`}
              onClick={onToggle}
              className="text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:-outline-offset-5 focus-visible:after:outline-on-day week:hidden"
            >
              {name}
            </button>
          )}
          <span className={onToggle ? "hidden week:block" : ""}>{name}</span>
        </h2>
        {!isOpen && main && <ClosedLine id={`${id}-line`} main={main} meals={meals} week={week} isPast={isPast} />}
        {isFree && <FreeLine day={day} isToday={isToday} />}
      </div>
      {/* Closed, it is there for nobody. The columns always show it. The room above its title, for the dots of an umlaut, lies behind the name. */}
      <div
        className={`grid transition-[grid-template-rows,margin] duration-200 week:visible week:mt-0 week:grow week:grid-rows-[1fr] ${isOpen ? "-mt-1.5 grow grid-rows-[1fr]" : "invisible grid-rows-[0fr]"}`}
      >
        <div className="flex min-h-0 flex-col overflow-clip week:overflow-visible">
          <DayPanel day={day} week={week} />
        </div>
      </div>
    </section>
  );
}

/** Short while the day is closed, and in the columns except for today. Heard, it is always the whole name. */
function DayName({ day: { date, name, long, number }, isToday, isOpen }: { day: Day; isToday: boolean; isOpen: boolean }) {
  const { t, locale } = useI18n();
  const today = t.week.today.toLowerCase();
  const short = formatShortDay(dateOf(date), locale);
  return (
    <>
      <span className={isOpen ? "flex flex-wrap gap-x-2 week:sr-only" : "sr-only"}>
        <span className="inline-block whitespace-nowrap first-letter:uppercase">{name}</span> <span className="font-medium">{isToday ? today : long}</span>
      </span>
      {!isOpen && <span aria-hidden="true" className="inline-block min-w-9.5 week:hidden">{short}</span>}
      <span aria-hidden="true" className="hidden flex-wrap justify-between gap-x-2 week:flex">
        <span className="inline-block whitespace-nowrap first-letter:uppercase">{isToday ? name : short}</span>
        <span className="font-medium">{isToday ? `${today}, ${number}` : number}</span>
      </span>
    </>
  );
}

type ClosedLineProps = { id: string; main: Meal; meals: Meal[]; week: WeekData; isPast: boolean };

/** What a closed day says: its main dish, and in one line what else there is. Of a day that is over, only that it was eaten. */
function ClosedLine({ id, main, meals, week, isPast }: ClosedLineProps) {
  const i18n = useI18n();
  const isSkipped = main.status === "skipped";
  const isEaten = isPast && !isSkipped;
  const line = isEaten ? "" : besideMainText(main, meals, week.people, i18n);
  const showsPlate = !isPast && hasPlate(main);
  return (
    <>
      <p id={id} className={`min-w-0 grow leading-[1.15] week:hidden @max-[16rem]:order-1 @max-[16rem]:basis-full ${showsPlate ? "pr-19.5 @max-[18rem]:pr-0" : ""} ${isPast ? "font-medium" : "text-[1.1875rem] font-semibold"}`}>
        <span lang="de" className={`block text-balance hyphens-auto ${isSkipped ? "line-through" : ""}`}>{main.title}</span>{" "}
        {line && <span className="mt-0.5 block text-sm leading-tight font-medium hyphens-auto">{line}</span>}
        {isEaten && <span className="sr-only">{i18n.t.week.eaten}</span>}
      </p>
      {isEaten && <Check className="ml-auto size-5 shrink-0 week:hidden" aria-hidden="true" />}
      {showsPlate && (
        <span className="pointer-events-none absolute top-1/2 -right-5.5 size-26 -translate-y-1/2 week:hidden @max-[18rem]:hidden">
          <DishPlate imageId={imageOf(main)} title={main.title} isSmall className="size-full" />
        </span>
      )}
    </>
  );
}

/** An empty day needs no opening: it starts to plan right away. */
function FreeLine({ day, isToday }: { day: Day; isToday: boolean }) {
  const { t } = useI18n();
  const { label, button } = useAddMeal(day);
  return (
    <button {...button} className="flex grow items-center justify-between gap-2 text-left font-medium after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:-outline-offset-5 focus-visible:after:outline-on-day week:hidden">
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="text-[1.1875rem] leading-[1.15]">
        {t.week.plan}
        {isToday && <span className="mt-0.5 block text-sm">{t.week.today.toLowerCase()}</span>}
      </span>
      <Plus className="size-6 shrink-0" aria-hidden="true" />
    </button>
  );
}
