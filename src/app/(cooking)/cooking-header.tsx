"use client";

import { Carrot, ChevronDown, Languages, X } from "lucide-react";
import type { Titled } from "@/domain/translation";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { dayName } from "../(app)/plan/week-data";
import { LeaveLink } from "./leave-link";
import type { Place } from "./place";
import { ProgressBar } from "./progress-bar";

type CookingHeaderProps = Titled & {
  /** Undefined if the recipe is not translated. */
  original?: { isShown: boolean; onToggle: () => void };
  steps: number;
  place: Place;
  /** That of the meal, where nothing else on the page says which day has this colour. */
  date?: string;
  onSteps: () => void;
  /** Undefined where they are on the page anyway. */
  onIngredients?: () => void;
};

/**
 * The way out, the dish, and how far it is, which opens the list of the steps. On a phone on its side, all of it shares a
 * line, as the step needs the height. With large text on a small phone, every part has a line of its own, and the day fits
 * beside the way out. What is between them does not grow with the text, so that some of the step is seen as well.
 */
export function CookingHeader({ title, titleLang, original, steps, place, date, onSteps, onIngredients }: CookingHeaderProps) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const isAtStep = place !== 0 && place !== "end";
  return (
    <header className="@container px-[min(1.25rem,6.25vw)] pt-[max(16px,env(safe-area-inset-top))] side:col-start-2 side:row-start-1 not-screen-high:landscape:pt-2 desk:px-(--desk-edge) desk:pt-(--desk-edge)">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3.5 @max-[12rem]:justify-between @max-[12rem]:gap-y-[8px] not-screen-high:gap-y-1">
        <div className="flex min-w-0 grow basis-full items-center gap-3 @max-[12rem]:contents not-screen-high:@min-[32rem]:basis-0">
          <LeaveLink
            label={t.cooking.leave}
            className="grid size-[min(3rem,20vw)] shrink-0 place-items-center rounded-full bg-[light-dark(var(--ink),var(--quiet))] text-[light-dark(var(--ground),var(--ink))] hover:ring-2 hover:ring-ink forced-colors:border-2"
          >
            <X className="size-6" aria-hidden="true" />
          </LeaveLink>
          <h1 lang={titleLang} className="min-w-0 grow text-base leading-[1.15] font-bold tracking-normal @max-[12rem]:order-1 @max-[12rem]:basis-full desk:text-[1.375rem]">
            {title}
          </h1>
          {original && (
            <button
              type="button"
              aria-pressed={original.isShown}
              aria-label={t.recipe.showOriginal}
              title={t.recipe.showOriginal}
              onClick={original.onToggle}
              className="grid size-[min(3rem,20vw)] shrink-0 place-items-center rounded-full bg-quiet hover:bg-line aria-pressed:bg-ink aria-pressed:text-ground forced-colors:border-2"
            >
              <Languages className="size-5.5" aria-hidden="true" />
            </button>
          )}
          {onIngredients && (
            // Upright, the button is at the bottom. On a desk, the ingredients stand beside the step.
            <button
              type="button"
              onClick={onIngredients}
              className="hidden min-h-12 shrink-0 items-center gap-2 rounded-full bg-quiet px-4 font-semibold hover:bg-line side:flex forced-colors:border-2"
            >
              <Carrot className="size-5" aria-hidden="true" />
              <span className="@max-[24rem]:sr-only">{t.recipe.ingredients}</span>
            </button>
          )}
        </div>
        {steps > 0 && (
          <div className="flex basis-full flex-wrap items-center justify-between gap-x-1 @max-[12rem]:contents not-screen-high:flex-nowrap not-screen-high:gap-x-3 not-screen-high:@min-[32rem]:shrink-0 not-screen-high:@min-[32rem]:basis-auto">
            <div className="contents not-screen-high:grid not-screen-high:min-w-24 not-screen-high:grow not-screen-high:gap-1">
              <div className="basis-full @max-[12rem]:order-1">
                <ProgressBar steps={steps} place={place} />
              </div>
              {date && <p className="order-1 font-semibold first-letter:uppercase @max-[12rem]:order-none">{dayName(date, i18n)}</p>}
            </div>
            <button
              type="button"
              onClick={onSteps}
              className="-ml-[min(0.75rem,3vw)] flex min-h-[44px] items-center gap-1 rounded-full px-[min(0.75rem,3vw)] text-left font-semibold hover:bg-quiet @max-[12rem]:order-1 not-screen-high:shrink-0"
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
