"use client";

import { Carrot, ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { Rim } from "./rim";

type CookingHeaderProps = {
  title: string;
  steps: number;
  /** Undefined before the first step and after the last one. */
  step?: number;
  /** How many steps are behind, with the one in view. */
  done: number;
  leaveTo: string;
  onSteps: () => void;
  onIngredients: () => void;
};

/** The way out, the dish, and the plate of the app with a segment for every step, which opens the list of them. */
export function CookingHeader({ title, steps, step, done, leaveTo, onSteps, onIngredients }: CookingHeaderProps) {
  const { t, locale } = useI18n();
  return (
    <header className="@container border-b-2 border-ground pt-safe-2 pr-safe-3 pb-2 pl-safe-2 landscape:col-start-2 landscape:row-start-1 landscape:px-3">
      {/* With large text, the title gets a line of its own. */}
      <div className="flex items-center gap-2 @max-[17rem]:flex-wrap @max-[17rem]:justify-between">
        <Link
          href={leaveTo}
          replace
          aria-label={t.cooking.leave}
          className="grid size-12 shrink-0 place-items-center rounded-control text-muted hover:text-ink"
        >
          <X className="size-6" aria-hidden="true" />
        </Link>
        <h1
          lang="de"
          className="line-clamp-2 min-w-0 grow text-base leading-5 wide:text-lg @max-[17rem]:order-last @max-[17rem]:basis-full @max-[17rem]:px-3"
        >
          {title}
        </h1>
        {step !== undefined && (
          // Upright, the button is at the bottom. On a wide screen, the ingredients stand beside the step.
          <button
            type="button"
            onClick={onIngredients}
            className="hidden min-h-12 shrink-0 items-center gap-2 rounded-control px-3 font-semibold text-enamel hover:bg-enamel-soft landscape:flex wide:screen-high:landscape:hidden"
          >
            <Carrot className="size-5" aria-hidden="true" />
            <span className="@max-[26rem]:sr-only">{t.recipe.ingredients}</span>
          </button>
        )}
        {steps > 0 && (
          <button
            type="button"
            onClick={onSteps}
            className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-control pr-1 pl-1 text-sm font-semibold text-enamel hover:bg-enamel-soft"
          >
            <span className="relative grid size-14 place-items-center">
              <Rim
                parts={Array.from({ length: steps }, () => 1)}
                isFilled={(index) => index < done}
                className="absolute inset-0 rounded-full bg-plate p-0.5 text-rim"
              />
              <span className="relative text-lg font-bold text-rim tabular-nums">{step}</span>
            </span>
            <span className="@max-[17rem]:sr-only">
              {step === undefined ? plural(t.cooking.allSteps, steps, locale) : fill(t.cooking.ofSteps, { count: steps })}
            </span>
            <span className="sr-only">. {t.cooking.steps}</span>
            <ChevronDown className="size-4 @max-[11rem]:hidden" aria-hidden="true" />
          </button>
        )}
      </div>
    </header>
  );
}
