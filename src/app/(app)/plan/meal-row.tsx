"use client";

import { Apple, NotebookPen, Soup } from "lucide-react";
import { leftoverAvailable } from "@/domain/portions";
import { servingsOf } from "@/domain/dividing";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { RecipePicture } from "../rezepte/recipe-picture";
import { usePlanner } from "./planner";
import { eatersText, portions } from "./texts";
import { dayName, type Meal, type WeekData } from "./week-data";

type MealRowProps = { meal: Meal; week: WeekData; isPast: boolean };

/** A meal in the week. The whole row opens it. Past ones are only a line. */
export function MealRow({ meal, week, isPast }: MealRowProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { open } = usePlanner();
  const facts = [eatersText(meal, week.people, i18n), ...factsOf(meal, i18n)].flatMap((fact) => fact || []);
  const isSkipped = meal.status === "skipped";
  return (
    <li>
      <button
        type="button"
        onClick={() => open({ meal })}
        className={`flex w-full gap-3 px-4 text-left -outline-offset-4 hover:bg-enamel-soft week:flex-col week:gap-1.5 week:px-2 week:py-2 ${isPast ? "min-h-11 items-baseline py-2" : "items-center py-3"}`}
      >
        <Picture meal={meal} isPast={isPast} />
        <span className="min-w-0 grow week:w-full">
          <span className="block text-sm text-muted">{t.slots[meal.slot]}</span>
          <span lang="de" className={`block font-semibold hyphens-auto [font-stretch:88%] ${isSkipped ? "text-muted line-through" : ""}`}>
            {meal.title}
          </span>
          <span className="block text-sm text-muted">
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
    </li>
  );
}

/** What is worth knowing before opening the meal. Everything else is in the sheet. */
function factsOf(meal: Meal, i18n: I18n): (string | false)[] {
  const { t } = i18n;
  const status = meal.status !== "planned" && t.week[meal.status];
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
  const place = `size-16 shrink-0 rounded-control week:h-16 week:w-full ${isPast ? "hidden week:block" : ""}`;
  if (meal.type === "food" || meal.type === "note") {
    const Icon = ICONS[meal.type];
    return (
      <span className={`${isPast ? "hidden" : "grid"} size-16 shrink-0 place-items-center rounded-control bg-enamel-soft text-enamel week:hidden`}>
        <Icon className="size-6" aria-hidden="true" />
      </span>
    );
  }
  const isBig = meal.slot === "mittagessen" || meal.slot === "abendessen";
  return (
    <span className={`relative shrink-0 ${isPast ? "hidden week:block" : ""} ${meal.imageId && isBig ? "" : "week:hidden"} week:w-full`}>
      <RecipePicture imageId={meal.imageId} isSmall className={place} />
      {meal.type === "leftover" && (
        <span className="absolute -right-1.5 -bottom-1.5 grid size-7 place-items-center rounded-full border-2 border-surface bg-enamel text-on-enamel week:right-1 week:bottom-1">
          <Soup className="size-4" aria-hidden="true" />
        </span>
      )}
    </span>
  );
}
