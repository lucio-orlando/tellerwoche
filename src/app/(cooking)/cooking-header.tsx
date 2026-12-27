"use client";

import { Carrot, ChevronDown, X } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { LeaveLink } from "./leave-link";
import type { Place } from "./place";
import { ProgressBar } from "./progress-bar";

type CookingHeaderProps = {
  title: string;
  steps: number;
  place: Place;
  onSteps: () => void;
  /** Undefined where they are on the page anyway. */
  onIngredients?: () => void;
};

/**
 * The way out, the dish, and how far it is, which opens the list of the steps. On a phone on its side, all of it shares a
 * line, as the step needs the height.
 */
export function CookingHeader({ title, steps, place, onSteps, onIngredients }: CookingHeaderProps) {
  const { t, locale } = useI18n();
  const isAtStep = place !== 0 && place !== "end";
  return (
    <header className="@container px-[min(1.25rem,6.25vw)] pt-safe-4 landscape:col-start-2 landscape:row-start-1 not-screen-high:landscape:pt-2 wide:px-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3.5 not-screen-high:gap-y-1">
        {/* With large text, the title gets a line of its own. */}
        <div className="flex min-w-0 grow basis-full items-center gap-3 @max-[12rem]:flex-wrap @max-[12rem]:justify-between not-screen-high:@min-[32rem]:basis-0">
          <LeaveLink
            label={t.cooking.leave}
            className="grid size-[min(3rem,20vw)] shrink-0 place-items-center rounded-full bg-[light-dark(var(--ink),var(--quiet))] text-[light-dark(var(--ground),var(--ink))] hover:ring-2 hover:ring-ink forced-colors:border-2"
          >
            <X className="size-6" aria-hidden="true" />
          </LeaveLink>
          <h1 lang="de" className="min-w-0 grow text-base leading-[1.15] font-bold tracking-normal @max-[12rem]:order-last @max-[12rem]:basis-full wide:screen-high:text-row">
            {title}
          </h1>
          {onIngredients && (
            // Upright, the button is at the bottom. On a wide screen, the ingredients stand beside the step.
            <button
              type="button"
              onClick={onIngredients}
              className="hidden min-h-12 shrink-0 items-center gap-2 rounded-full bg-quiet px-4 font-semibold hover:bg-line landscape:flex wide:screen-high:landscape:hidden forced-colors:border-2"
            >
              <Carrot className="size-5" aria-hidden="true" />
              <span className="@max-[24rem]:sr-only">{t.recipe.ingredients}</span>
            </button>
          )}
        </div>
        {steps > 0 && (
          <div className="grid basis-full grid-cols-[minmax(0,1fr)] items-center gap-x-3 not-screen-high:grid-cols-[minmax(0,1fr)_auto] not-screen-high:@min-[32rem]:basis-56">
            <ProgressBar steps={steps} place={place} />
            <button
              type="button"
              onClick={onSteps}
              className="-ml-[min(0.75rem,3vw)] flex min-h-[44px] items-center gap-1 justify-self-start rounded-full px-[min(0.75rem,3vw)] text-left font-semibold hover:bg-quiet"
            >
              {isAtStep ? fill(t.cooking.step, { number: place, count: steps }) : plural(t.cooking.allSteps, steps, locale)}
              <span className="sr-only">. {t.cooking.steps}</span>
              <ChevronDown className="size-[min(1.25rem,7cqi)] shrink-0" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
