"use client";

import { useI18n } from "@/i18n/client";
import { SheetBody, SheetHeader } from "@/ui/sheet";
import type { Dish } from "./load-dish";
import type { Place } from "./place";

type StepListProps = { dish: Dish; place: Place; onJump: (place: Place) => void };

/** Every place of the recipe, to jump to. */
export function StepList({ dish, place, onJump }: StepListProps) {
  const { t } = useI18n();
  const places: { place: Place; text: string }[] = [
    { place: 0, text: t.recipe.ingredients },
    ...dish.steps.map(({ text }, i) => ({ place: i + 1, text })),
    { place: "end", text: t.cooking.dishUp },
  ];
  return (
    <>
      <SheetHeader title={t.cooking.steps} />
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
                  className="flex min-h-13 w-full items-baseline gap-3 rounded-control px-3 py-3 text-left -outline-offset-4 hover:bg-enamel-soft aria-[current]:bg-enamel-soft"
                >
                  <span className="w-7 shrink-0 text-lg font-bold text-enamel tabular-nums" aria-hidden="true">
                    {isStep && target}
                  </span>
                  <span lang={isStep ? "de" : undefined} className={isStep ? "line-clamp-2 min-w-0" : "min-w-0 font-semibold"}>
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
