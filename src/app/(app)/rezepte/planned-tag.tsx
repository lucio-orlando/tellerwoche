import { addDays } from "@/domain/dates";
import type { I18n } from "@/i18n/client";
import { colon } from "@/i18n/format";
import type { NextDay } from "@/server/recipe-days";
import { DayTag } from "@/ui/day-tag";

/** When the recipes of a list are cooked next, by their ids. */
export type Plan = { today: string; days: Map<string, NextDay> };

/** In a week from now, the name of a day alone would be that of one that comes sooner. */
export const needsDate = (date: string, today: string) => date > addDays(today, 6);

/** The next day of a recipe. */
export function PlannedTag({ day: { date }, today, i18n: { t, locale } }: { day: NextDay; today: string; i18n: I18n }) {
  return (
    <>
      <span className="sr-only">{`${t.plan.planned}${colon(locale)}`}</span>
      <DayTag date={date} today={today} withDate={needsDate(date, today)} />
    </>
  );
}
