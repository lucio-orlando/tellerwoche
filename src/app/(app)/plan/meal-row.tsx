"use client";

import { CookingPot } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { leftoverAvailable } from "@/domain/portions";
import { servingsOf } from "@/domain/dividing";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { buttonClass } from "@/ui/button";
import { DishPlate } from "@/ui/dish-plate";
import { usePlanner } from "./planner";
import { eatersText, leftoverText, mealForText, portions, statusText } from "./texts";
import type { Meal, WeekData } from "./week-data";

type MealRowProps = {
  meal: Meal;
  week: WeekData;
  /** The one in large letters, and on a phone with its plate, which the day around it leaves room for. */
  isMain?: boolean;
  /** Goes right below it, and beside another meal than the main dish on a phone. */
  children?: ReactNode;
};

/** A meal of a day that is open, or of a column. All of it is one button that opens it. */
export function MealRow({ meal, week, isMain, children }: MealRowProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { open } = usePlanner();
  const eaters = eatersText(meal, week.people, i18n);
  const facts = factsOf(meal, meal.date < week.today, i18n);
  const details = [eaters, ...facts].filter((detail) => detail !== "");
  const mainTitle = `${MAIN_TITLE} ${meal.date === week.today ? TODAYS_TITLE : `week:font-bold ${COLUMN_TITLE}`}`;
  return (
    <li className={`week:mb-4 ${isMain ? "" : `max-week:mt-1 max-week:pr-(--beside-plate) ${children ? BESIDE_EACH_OTHER : ""}`}`}>
      <button
        type="button"
        onClick={() => open({ meal })}
        className={`block w-full rounded-tag text-left font-medium hover:[&_[lang]]:underline ${isMain ? "" : "py-0.5 max-week:min-h-11"}`}
      >
        <span className={`text-sm week:block ${isMain ? "sr-only week:not-sr-only" : "hidden"}`}>{t.slots[meal.slot]}</span>
        <span
          lang={meal.titleLang}
          className={`block hyphens-auto ${meal.status === "skipped" ? "line-through" : ""} ${isMain ? mainTitle : `${OTHER_TITLE} ${COLUMN_TITLE}`}`}
        >
          {meal.title}
        </span>
        {isMain && (
          <span className="relative mt-1.5 block week:hidden">
            <span className="block pr-(--beside-rim)">
              <span aria-hidden="true">{mealForText(meal, week.people, i18n)}</span>
              <span className="sr-only">{eaters}</span>
              {/* Each stays together at the end of a line, as "1 Portion übrig" is one thing. */}
              {facts.map((fact) => <Fragment key={fact}> · <span className="inline-block">{fact}</span></Fragment>)}
            </span>
            {hasPlate(meal) && (
              <span className="absolute -top-2 -right-10.5 size-(--plate-size) @max-[16rem]:hidden">
                <DishPlate imageId={imageOf(meal)} title={meal.title} isSmall className="size-full" />
              </span>
            )}
          </span>
        )}
        {/* In a column, one below the other, and the time stands above the name. */}
        <span className={isMain ? "mt-1 hidden week:block" : "block max-week:text-sm week:mt-1"}>
          {!isMain && <span className="week:hidden">{`${t.slots[meal.slot]}${details.length > 0 ? ", " : ""}`}</span>}
          {details.map((detail, at) => (
            <Fragment key={detail}>
              {!isMain && at > 0 && <span className="week:hidden">, </span>}
              <span className="inline-block week:block">{detail}</span>
            </Fragment>
          ))}
        </span>
      </button>
      {children}
    </li>
  );
}

/**
 * For every other meal than the main dish, as one filled button is enough for a day. On a phone it is small and stands
 * at the side, as a line of its own would push the last day out of view.
 */
export function CookLink({ meal }: { meal: Meal }) {
  const { t } = useI18n();
  return (
    <Link
      href={cookingOf(meal)}
      aria-label={fill(t.cooking.of, { title: meal.title })}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-tag font-bold underline-offset-4 hover:underline max-week:@min-[18rem]:min-w-11 max-week:@min-[18rem]:shrink-0 max-week:@min-[18rem]:flex-col max-week:@min-[18rem]:justify-center max-week:@min-[18rem]:gap-0 max-week:@min-[18rem]:text-tag"
    >
      <CookingPot className="size-5.5 shrink-0" aria-hidden="true" />
      {t.cooking.title}
    </Link>
  );
}

/** As large as the longest usual word fits on the narrowest phone. */
const MAIN_TITLE = "text-[min(var(--text-dish),11.5cqi)] leading-[0.98] font-extrabold tracking-[-0.022em] text-balance";
const TODAYS_TITLE = "week:mt-1.5 week:text-[min(var(--text-xl),10.5cqi)]";
const OTHER_TITLE = "font-bold leading-tight max-week:text-balance max-week:@min-[18rem]:[hyphenate-limit-chars:14_5_5]";
/** Except for the main dish of today. */
const COLUMN_TITLE = "week:text-row week:leading-[1.1] week:tracking-[-0.01em]";

/** A meal and the way to cook it, which stays close to it however wide the band is. */
const BESIDE_EACH_OTHER =
  "*:min-w-0 max-week:@min-[18rem]:flex max-week:@min-[18rem]:items-center max-week:@min-[18rem]:gap-1 max-week:@min-[18rem]:*:w-auto max-week:@min-[30rem]:gap-5";

/** The way to its steps, for a main dish. */
export function CookButton({ meal }: { meal: Meal }) {
  const { t } = useI18n();
  return (
    <Link href={cookingOf(meal)} aria-label={fill(t.cooking.of, { title: meal.title })} className={buttonClass("day")}>
      <CookingPot className="size-6 shrink-0" aria-hidden="true" />
      {t.cooking.title}
    </Link>
  );
}

const cookingOf = ({ id }: Meal) => `/plan/${id}/kochen`;

/** Only a dish that is not cooked yet, on its day. */
export const isToCook = ({ type, status, date }: Meal, { today }: WeekData) => type === "recipe" && status === "planned" && date === today;

/** "Mia eats out" is on no plate. */
export const hasPlate = ({ type }: Meal) => type !== "note";
export const imageOf = (meal: Meal) => ("imageId" in meal ? meal.imageId : null);

/** What is worth knowing before opening the meal. Everything else is in the sheet. */
function factsOf(meal: Meal, isPast: boolean, i18n: I18n): string[] {
  const { t } = i18n;
  // That a past meal was cooked goes without saying.
  const status = (meal.status === "skipped" || (meal.status === "cooked" && !isPast)) && statusText(meal.status, meal, i18n);
  const left = meal.type === "recipe" ? servingsOf(leftoverAvailable(meal.leftoverShare, [meal.leftoverTaken]), meal.servingsToCook) : 0;
  return [
    leftoverText(meal, i18n),
    left > 0.05 && meal.status !== "skipped" && portions(t.week.leftOver, left, i18n),
    meal.type === "recipe" && meal.recipeServings === null && t.week.noServings,
    status,
  ].flatMap((fact) => fact || []);
}
