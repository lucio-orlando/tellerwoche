import { z } from "zod";
import { addDays, dateOf, mondayOf, todayInZurich } from "@/domain/dates";
import { isPlannable } from "@/domain/meal";
import type { Total } from "@/domain/nutrition";
import type { I18n } from "@/i18n/client";
import { formatDate, formatDays } from "@/i18n/format";
import type { MemberCtx } from "@/server/ctx";
import { idInput } from "@/server/ids";
import { hasRecipes } from "@/server/meal-choices";
import { dayWithin } from "@/server/meal-input";
import { type DayTotal, getWeek } from "@/server/plan";
import type { MealView } from "@/server/planned-meals";
import { hasEarlierMeals } from "@/server/take-over";
import { weekName } from "./texts";
import { dayName, type PersonTotal, type WeekData } from "./week-data";

const query = z.object({
  /** Any day of the week will do. Anything else shows the current one. */
  woche: dayWithin(20 * 366).optional().catch(undefined),
  /** The recipe that somebody wants to plan from its own page. */
  planen: idInput.optional().catch(undefined),
});

/** The day that the address of the page asks for. */
export function dayAsked(params: unknown): string | undefined {
  const { woche } = query.parse(params);
  return woche;
}

/** The recipe that it asks to plan. */
export function recipeAsked(params: unknown): string | undefined {
  const { planen } = query.parse(params);
  return planen;
}

export async function loadWeekFor(ctx: MemberCtx, day: string | undefined, i18n: I18n): Promise<WeekData> {
  const today = todayInZurich();
  return loadWeek(ctx, day ?? today, today, i18n);
}

export async function loadWeek(ctx: MemberCtx, day: string, today: string, i18n: I18n): Promise<WeekData> {
  const { locale } = i18n;
  const monday = mondayOf(day);
  const sunday = addDays(monday, 6);
  const isOpen = sunday >= today && isPlannable(sunday, today);
  const [week, isAnyRecipe, canTakeOver] = await Promise.all([getWeek(ctx, day), hasRecipes(ctx), isOpen && hasEarlierMeals(ctx, monday)]);
  const eaten = new Set(week.days.flatMap(({ meals }) => meals.flatMap(({ eaters }) => eaters.map(({ personId }) => personId))));
  const range = (month: "long" | "short") => formatDays(dateOf(monday), dateOf(sunday), locale, month);
  return {
    monday,
    today,
    viewerId: ctx.personId,
    title: weekName(monday, today, i18n),
    range: range("long"),
    shortRange: range("short"),
    // Whoever has left is only named where they ate.
    people: week.people
      .filter(({ id, isRemoved }) => !isRemoved || eaten.has(id))
      .map(({ id, name, isRemoved, goals }) => ({ id, name, isRemoved, goals })),
    days: week.days.map(({ date, meals, totals }) => ({
      date,
      name: dayName(date, i18n),
      long: formatDate(dateOf(date), locale, { day: "numeric", month: "long" }),
      number: formatDate(dateOf(date), locale, { day: "numeric" }),
      meals,
      totals: totals.flatMap((total) => totalOfDay(total, meals)),
    })),
    hasRecipes: isAnyRecipe,
    canTakeOver,
  };
}

/** Only for people who eat something that day. Rounded, as nobody reads more. */
function totalOfDay({ personId, total, uncounted }: DayTotal, meals: MealView[]): PersonTotal[] {
  const eaten = meals.filter(({ status, eaters }) => status !== "skipped" && eaters.some((eater) => eater.personId === personId));
  if (eaten.length === 0) return [];
  const uncertain = eaten.reduce((sum, meal) => sum + meal.uncertain, 0);
  return [{ personId, total: rounded(total), uncounted, uncertain }];
}

const rounded = ({ macros: { kcal, protein, fat, carbs }, missing }: Total): Total => ({
  macros: { kcal: Math.round(kcal), protein: Math.round(protein), fat: Math.round(fat), carbs: Math.round(carbs) }, missing,
});
