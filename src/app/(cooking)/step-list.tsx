"use client";

import { useI18n } from "@/i18n/client";
import { SheetBody, SheetHeader } from "@/ui/sheet";
import type { Dish } from "./load-dish";

type StepListProps = { dish: Dish; place: number; onJump: (place: number) => void };

/** Every place of the recipe, to jump to. */
export function StepList({ dish, place, onJump }: StepListProps) {
  const { t } = useI18n();
  // In the order of ./place.ts.
  const places = [
    { text: t.recipe.ingredients },
    ...dish.steps.map(({ text }, i) => ({ number: i + 1, text })),
    { text: t.cooking.dishUp },
  ];
  return (
    <>
      <SheetHeader title={t.cooking.steps} />
      <SheetBody>
        <ol className="-mx-2 grid gap-1">
          {places.map((entry, index) => {
            const isStep = "number" in entry;
            return (
              <li key={index}>
                <button
                  type="button"
                  aria-current={index === place ? "step" : undefined}
                  onClick={() => onJump(index)}
                  className="flex min-h-13 w-full items-baseline gap-3 rounded-control px-3 py-3 text-left -outline-offset-4 hover:bg-enamel-soft aria-[current]:bg-enamel-soft"
                >
                  <span className="w-7 shrink-0 text-lg font-bold text-enamel tabular-nums" aria-hidden="true">
                    {isStep && entry.number}
                  </span>
                  <span lang={isStep ? "de" : undefined} className={isStep ? "line-clamp-2 min-w-0" : "min-w-0 font-semibold"}>
                    {entry.text}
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
