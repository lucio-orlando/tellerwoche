"use client";

import { Apple, CookingPot, NotebookPen, Soup } from "lucide-react";
import Link from "next/link";
import { leftoverAvailable } from "@/domain/portions";
import { servingsOf } from "@/domain/dividing";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { RecipePicture } from "../rezepte/recipe-picture";
import { usePlanner } from "./planner";
import { eatersText, portions, statusText } from "./texts";
import { dayName, type Meal, type WeekData } from "./week-data";

type MealRowProps = { meal: Meal; week: WeekData; isPast: boolean };

/** A meal in the week. The whole row opens it. Past ones are only a line, like the small ones in the columns. */
export function MealRow({ meal, week, isPast }: MealRowProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { open } = usePlanner();
  const facts = [eatersText(meal, week.people, i18n), ...factsOf(meal, isPast, i18n)].flatMap((fact) => fact || []);
  const isSkipped = meal.status === "skipped";
  // In the columns, a breakfast and a snack only get two lines, so that the totals stay in view.
  const isBig = isBigMeal(meal);
  const isToCook = meal.type === "recipe" && meal.status === "planned" && meal.date === week.today;
  return (
    <li className="flex items-stretch @max-[11rem]:flex-wrap week:block">
      <button
        type="button"
        onClick={() => open({ meal })}
        title={isBig ? undefined : [meal.title, ...facts].join(" · ")}
        className={`flex w-full min-w-0 gap-3 px-4 text-left -outline-offset-4 hover:bg-enamel-soft week:flex-col week:items-stretch week:gap-1 week:px-2 week:py-1.5 ${isPast ? "min-h-11 items-baseline py-2" : "items-center py-3"}`}
      >
        <Picture meal={meal} isPast={isPast} />
        <span className="min-w-0 grow week:w-full">
          <span className={`block text-sm text-muted ${isBig ? "" : "week:truncate"}`}>
            {t.slots[meal.slot]}
            {!isBig && facts.map((fact) => <span key={fact} className="hidden week:inline"> · {fact}</span>)}
          </span>
          <span
            lang="de"
            className={`block font-semibold hyphens-auto [font-stretch:88%] week:leading-5 ${isBig ? "" : "week:truncate"} ${isSkipped ? "text-muted line-through" : ""}`}
          >
            {meal.title}
          </span>
          <span className={`block text-sm text-muted ${isBig ? "" : "week:hidden"}`}>
            {facts.map((fact, place) => (
              // One below the other in the narrow columns.
              <span key={fact} className="week:block">
                {place > 0 && <span className="week:hidden"> · </span>}
                {fact}
              </span>
            ))}
          </span>
        </span>
      </button>
      {isToCook && (
        <Link
          href={`/plan/${meal.id}/kochen`}
          aria-label={fill(t.cooking.of, { title: meal.title })}
          className="flex min-h-11 shrink-0 flex-col items-center justify-center gap-0.5 px-4 @max-[11rem]:w-full @max-[11rem]:flex-row @max-[11rem]:justify-start text-sm font-semibold text-enamel -outline-offset-4 hover:bg-enamel-soft week:flex-row week:justify-start week:gap-1.5 week:px-2"
        >
          <CookingPot className="size-6 week:size-5" aria-hidden="true" />
          {t.cooking.title}
        </Link>
      )}
    </li>
  );
}

const isBigMeal = ({ slot }: Meal) => slot === "mittagessen" || slot === "abendessen";

/** What is worth knowing before opening the meal. Everything else is in the sheet. */
function factsOf(meal: Meal, isPast: boolean, i18n: I18n): (string | false)[] {
  const { t } = i18n;
  // That a past meal was cooked goes without saying.
  const status = (meal.status === "skipped" || (meal.status === "cooked" && !isPast)) && statusText(meal.status, meal, i18n);
  if (meal.type === "leftover") return [fill(t.week.leftoverOf, { day: dayName(meal.source.date, i18n) }), status];
  if (meal.type !== "recipe") return [status];
  const left = servingsOf(leftoverAvailable(meal.leftoverShare, [meal.leftoverTaken]), meal.servingsToCook);
  return [
    left > 0.05 && meal.status !== "skipped" && portions(t.week.leftOver, left, i18n),
    meal.recipeServings === null && t.week.noServings,
    status,
  ];
}

const ICONS = { food: Apple, note: NotebookPen };

/** In the columns there is only room for real pictures of the two big meals. */
function Picture({ meal, isPast }: { meal: Meal; isPast: boolean }) {
  const place = `size-16 shrink-0 rounded-control week:h-14 week:w-full ${isPast ? "hidden week:block" : ""}`;
  if (meal.type === "food" || meal.type === "note") {
    const Icon = ICONS[meal.type];
    return (
      <span className={`${isPast ? "hidden" : "grid"} size-16 shrink-0 place-items-center rounded-control bg-enamel-soft text-enamel week:hidden @max-[16rem]:hidden`}>
        <Icon className="size-6" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className={`relative shrink-0 ${isPast ? "hidden week:block" : ""} ${meal.imageId && isBigMeal(meal) ? "" : "week:hidden"} week:w-full @max-[16rem]:hidden`}>
      <RecipePicture imageId={meal.imageId} isSmall className={place} />
      {meal.type === "leftover" && (
        <span className="absolute -right-1.5 -bottom-1.5 grid size-7 place-items-center rounded-full border-2 border-surface bg-enamel text-on-enamel week:right-1 week:bottom-1">
          <Soup className="size-4" aria-hidden="true" />
        </span>
      )}
    </span>
  );
}
