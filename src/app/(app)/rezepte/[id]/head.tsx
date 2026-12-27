import { ChevronLeft, Pencil } from "lucide-react";
import Link from "next/link";
import { mondayOf } from "@/domain/dates";
import type { I18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { NextDay } from "@/server/recipe-days";
import type { RecipeView } from "@/server/recipes";
import { dayProps } from "@/ui/day";
import { DishPlate } from "@/ui/dish-plate";
import { iconButtonClass } from "@/ui/icon-button";
import { whenText } from "../../plan/texts";
import { needsDate } from "../planned-tag";
import { WaysOn } from "./ways-on";

type HeadProps = {
  recipe: RecipeView;
  /** For when it is planned next, if it is. */
  day: NextDay | undefined;
  today: string;
  i18n: I18n;
};

/** Without a day, the area is grey. What is made for a day stands on it all the same, so it gets two colours as well. */
const NO_DAY = "[--day:var(--quiet)] [--on-day:var(--ink)]";

/** In large letters, a longer name would leave no room for the dish. */
const LONG = 60;

/**
 * The dish in the colour of its next day, from edge to edge. Beside the recipe on a wide screen, it reaches to the lower
 * edge and holds the ways on as well. On a phone they stand below it.
 */
export function Head({ recipe, day, today, i18n }: HeadProps) {
  const { id, title, imageId } = recipe;
  const { t } = i18n;
  const mealToday = day?.date === today ? day.mealId : undefined;
  return (
    <header className="wide:col-span-full week:top-19 week:col-span-1 week:self-start week:[@media(min-height:44rem)]:sticky">
      <div
        {...(day && dayProps(day.date, today))}
        className={`@container relative -mr-[max(1rem,env(safe-area-inset-right))] -ml-[max(1rem,env(safe-area-inset-left))] flex flex-col overflow-hidden bg-day text-on-day wide:-mr-[max(1.75rem,env(safe-area-inset-right))] wide:-ml-[max(1.75rem,env(safe-area-inset-left))] week:mr-0 week:min-h-[calc(100dvh-4.75rem)] ${day ? "" : NO_DAY}`}
      >
        <div className="absolute inset-x-0 top-0 z-1 flex justify-between pt-safe-3 pr-safe-3 pl-safe-3 wide:px-5 wide:pt-5">
          <Link href="/rezepte" aria-label={t.recipes.title} className={iconButtonClass("filled")}>
            <ChevronLeft className="size-5.5" aria-hidden="true" />
          </Link>
          <Link href={`/rezepte/${id}/bearbeiten`} aria-label={t.actions.edit} className={iconButtonClass("filled")}>
            <Pencil className="size-5" aria-hidden="true" />
          </Link>
        </div>
        {/* The upper edge cuts the plate off, and in a column its sides do too. An empty one takes less room, with its letter in sight. */}
        <div className="flex min-h-40 grow items-end justify-center week:pb-10">
          <div
            className={`flex min-h-0 items-end week:aspect-auto week:h-0 week:w-[min(34.5rem,118cqi)] week:shrink-0 ${imageId ? "aspect-3/2 w-[min(20.5rem,80cqi,60svh)]" : "aspect-5/4 w-[min(14rem,60cqi,45svh)]"}`}
          >
            <DishPlate imageId={imageId} title={title} className="aspect-square w-full" />
          </div>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1 pt-5 pr-safe-4 pb-5 pl-safe-4 wide:pr-7 wide:pl-safe-7 week:pt-0 week:pb-8">
          <p className="font-medium">{aboveTitle({ recipe, day, today }, i18n)}</p>
          <h1
            lang="de"
            className={`wrap-break-word [hyphenate-limit-chars:12_5_5] @max-[14rem]:[hyphenate-limit-chars:8_3_3] ${title.length > LONG ? "text-lg" : "text-dish @max-[18rem]:text-lg week:@min-[24rem]:text-xl"}`}
          >
            {title}
          </h1>
          <div className="mt-4 max-week:hidden">
            <WaysOn recipe={recipe} mealToday={mealToday} isOnDay i18n={i18n} />
          </div>
        </div>
      </div>
      <div className="mt-4.5 week:hidden">
        <WaysOn recipe={recipe} mealToday={mealToday} i18n={i18n} />
      </div>
    </header>
  );
}

/** When it is cooked, and otherwise how much it makes. */
function aboveTitle({ recipe: { servings }, day, today }: Omit<HeadProps, "i18n">, i18n: I18n): string {
  const { t, locale } = i18n;
  if (day?.date === today) return t.recipe.plannedToday[day.slot];
  if (day) return fill(t.recipe.plannedFor, { when: whenText(day, i18n, needsDate(day.date, today) ? mondayOf(today) : undefined) });
  return servings ? plural(t.recipes.servings, servings, locale) : t.recipes.noServings;
}
