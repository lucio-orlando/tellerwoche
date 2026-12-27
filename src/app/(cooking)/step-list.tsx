"use client";

import { useI18n } from "@/i18n/client";
import { SheetBody, SheetHeader } from "@/ui/sheet";
import type { Dish, MealToCook } from "./load-dish";
import type { Place } from "./place";

type StepListProps = {
  dish: Dish;
  place: Place;
  meal?: MealToCook;
  onJump: (place: Place) => void;
};

/** Every place of the recipe, to jump to. */
export function StepList({ dish, place, meal, onJump }: StepListProps) {
  const { t } = useI18n();
  const places: { place: Place; text: string }[] = [
    { place: 0, text: t.recipe.ingredients },
    ...dish.steps.map(({ text }, i) => ({ place: i + 1, text })),
    { place: "end", text: t.cooking.dishUp },
  ];
  return (
    <>
      <SheetHeader title={t.cooking.steps} above={meal && <span className="hyphens-auto">{meal.when}</span>} day={meal} />
      <SheetBody>
        <ol className="-mx-2 grid gap-1">
          {places.map(({ place: target, text }) => {
            const isStep = target !== 0 && target !== "end";
            return (
              <li key={target}>
                <button
                  type="button"
                  aria-current={target === place ? "step" : undefined}
                  onClick={() => onJump(target)}
                  className="flex min-h-13 w-full items-baseline gap-[min(0.75rem,3vw)] rounded-field px-[min(0.75rem,3vw)] py-3 text-left -outline-offset-4 hover:bg-quiet aria-[current]:bg-quiet"
                >
                  <span className="w-7 shrink-0 text-row font-bold text-ink tabular-nums" aria-hidden="true">
                    {isStep && target}
                  </span>
                  <span lang={isStep ? "de" : undefined} className={isStep ? "line-clamp-2 min-w-0" : "min-w-0 font-semibold hyphens-auto"}>
                    {text}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </SheetBody>
    </>
  );
}
