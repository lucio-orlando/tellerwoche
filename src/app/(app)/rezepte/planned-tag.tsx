import { addDays } from "@/domain/dates";
import type { I18n } from "@/i18n/client";
import type { NextDay } from "@/server/recipe-days";
import { DayTag } from "@/ui/day-tag";

/** When the recipes of a list are cooked next, by their ids. */
export type Plan = { today: string; days: Map<string, NextDay> };

/** The next day of a recipe. In a week from now, its name alone would be that of a day that comes sooner. */
export function PlannedTag({ day: { date }, today, i18n: { t } }: { day: NextDay; today: string; i18n: I18n }) {
  return (
    <>
      <span className="sr-only">{t.plan.planned}: </span>
      <DayTag date={date} today={today} withDate={date > addDays(today, 6)} />
    </>
  );
}
