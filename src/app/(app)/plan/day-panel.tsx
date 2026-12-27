"use client";

import { Plus } from "lucide-react";
import { isPlannable } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { buttonClass } from "@/ui/button";
import { DishPlate } from "@/ui/dish-plate";
import { DayTotals } from "./day-totals";
import { mainDishOf } from "./main-dish";
import { CookButton, CookLink, hasPlate, imageOf, isToCook, MealRow } from "./meal-row";
import { useAddMeal } from "./use-add-meal";
import type { Day, Meal, WeekData } from "./week-data";

type DayPanelProps = { day: Day; week: WeekData };

/**
 * All that a day has below its name. On a phone, what can be done stands beside the plate of the main dish, and in a
 * column below all meals, unless another of them is to be cooked as well.
 */
export function DayPanel({ day, week }: DayPanelProps) {
  const { date, meals, totals } = day;
  const main = mainDishOf(meals);
  const isToday = date === week.today;
  const isPast = date < week.today;
  const canAdd = isPlannable(date, week.today);
  // Then two buttons say "Kochen", and it has to be clear which dish each of them is for.
  const isOtherToCook = meals.some((meal) => meal !== main && isToCook(meal, week));
  return (
    <div className={`flex min-w-0 grow flex-col pt-1.5 pr-safe-5 pb-3 pl-safe-5 week:pt-0 week:pb-5 ${isToday ? "week:px-7" : "week:px-4"}`}>
      {main ? (
        <ul className={`flow-root ${hasPlate(main) ? BESIDE_PLATE : ""}`}>
          <MealRow meal={main} week={week} isMain>
            {/* So that the list holds the plate, however few meals there are, but for its rim, which the totals clear. */}
            <span aria-hidden="true" className="float-right h-[calc(var(--plate-size)-2.75rem)] w-0 week:hidden" />
            <div className={`mt-3 mb-1.5 flex flex-wrap gap-2 pr-(--beside-plate) ${isOtherToCook ? "week:pr-0" : "week:hidden"}`}>
              {isToCook(main, week) && <CookButton meal={main} />}
              {canAdd && <AddButton day={day} />}
            </div>
          </MealRow>
          {meals.map((meal) => meal !== main && <MealRow key={meal.id} meal={meal} week={week}>{isToCook(meal, week) && <CookLink meal={meal} />}</MealRow>)}
        </ul>
      ) : (
        canAdd && <div className="py-1 week:hidden"><AddButton day={day} /></div>
      )}
      {!isOtherToCook && (
        <div className="hidden flex-wrap items-center gap-2 week:flex">
          {main && isToCook(main, week) && <CookButton meal={main} />}
          {canAdd && (main || isPast ? <AddButton day={day} isSmall={!isToday} /> : <PlanButton day={day} isSmall={!isToday} />)}
        </div>
      )}
      {totals.length > 0 && <DayTotals totals={totals} week={week} date={date} />}
      {main && hasPlate(main) && <ColumnPlate meal={main} isToday={isToday} />}
    </div>
  );
}

/** A quarter of the plate lies beyond the edge. The line at its top only has to clear the rim. */
const BESIDE_PLATE =
  "[--plate-size:min(10.5rem,57cqi-3.375rem)] [--beside-plate:calc(var(--plate-size)-2.125rem)] [--beside-rim:calc(var(--plate-size)-3.5rem)] @max-[16rem]:[--plate-size:0rem]";

type AddButtonProps = { day: Day; isSmall?: boolean };

function AddButton({ day, isSmall }: AddButtonProps) {
  const { label, button } = useAddMeal(day);
  return (
    <button {...button} className={`${buttonClass("dayQuiet")} px-0! ${isSmall ? "min-h-11! min-w-11!" : ""}`}>
      <Plus className="size-6" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </button>
  );
}

/** For a column with nothing but this to say. The word goes below the plus where there is no room beside it. */
function PlanButton({ day, isSmall }: AddButtonProps) {
  const { t } = useI18n();
  const { label, button } = useAddMeal(day);
  return (
    // The ring of the focus goes past the end of the word, which gets no less room for it.
    <button {...button} className="group -mr-2 flex max-w-[calc(100%+0.5rem)] flex-wrap items-center gap-x-2 gap-y-1 rounded-field pr-2 text-left">
      <span
        aria-hidden="true"
        className={`grid shrink-0 place-items-center rounded-full border-[2.5px] border-on-day group-hover:ring-2 group-hover:ring-on-day ${isSmall ? "size-11" : "size-13"}`}
      >
        <Plus className="size-6" />
      </span>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="font-semibold">{t.week.plan}</span>
    </button>
  );
}

/** At the lower edge of a column, which cuts it off, but only where the text leaves room for it. */
function ColumnPlate({ meal, isToday }: { meal: Meal; isToday: boolean }) {
  const place = isToday
    ? "size-[min(88cqi,(100cqb-1.5rem)/0.6)] translate-y-[40%] [@container(min-height:9rem)]:block"
    : "size-[150cqi] translate-y-[45%] [@container(min-height:9.5rem)]:block";
  return (
    <div className={`pointer-events-none relative -mb-5 hidden min-h-0 grow [container-type:size] week:block ${isToday ? "-mx-7" : "-mx-4"}`}>
      <div className={`absolute bottom-0 left-1/2 hidden -translate-x-1/2 ${place}`}>
        <DishPlate imageId={imageOf(meal)} title={meal.title} isSmall={!isToday} className="size-full" />
      </div>
    </div>
  );
}
