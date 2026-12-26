import { dateOf } from "@/domain/dates";
import type { I18n } from "@/i18n/client";
import { formatDate } from "@/i18n/format";
import type { Goals } from "@/server/person-rows";
import type { DayTotal } from "@/server/plan";
import type { MealView } from "@/server/planned-meals";

// What the browser gets of a week. Nothing here tells more than that a goal is hidden.

/** `goals` is null if they are hidden from the viewer. */
export type Person = { id: string; name: string; isRemoved: boolean; goals: Goals | null };
export type Meal = MealView;
export type MealOf<T extends Meal["type"]> = Extract<Meal, { type: T }>;
/** `uncertain` counts ingredients that are only suggested. */
export type PersonTotal = DayTotal & { uncertain: number };
/** Names of days are written on the server: browsers may write them differently. */
export type Day = { date: string; name: string; long: string; number: string; meals: Meal[]; totals: PersonTotal[] };
export type WeekData = {
  monday: string;
  today: string;
  viewerId: string;
  title: string;
  range: string;
  shortRange: string;
  people: Person[];
  days: Day[];
  hasRecipes: boolean;
  /** Whether a day of it is still to come, and an earlier week has meals to take over. */
  canTakeOver: boolean;
};

/** A day on which everything was skipped is an empty one. */
export const isPlanned = ({ meals }: Pick<Day, "meals">) => meals.some(({ status }) => status !== "skipped");

export const dayName = (day: string, { locale }: Pick<I18n, "locale">) => formatDate(dateOf(day), locale, { weekday: "long" });
