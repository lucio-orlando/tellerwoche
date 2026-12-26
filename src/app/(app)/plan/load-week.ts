import { addDays, daysOf, mondayOf } from "@/domain/dates";
import type { Total } from "@/domain/nutrition";
import type { I18n } from "@/i18n/client";
import { fill, formatDate, formatDateRange } from "@/i18n/format";
import type { MemberCtx } from "@/server/ctx";
import { hasRecipes, plannedLeftovers } from "@/server/meal-choices";
import { type DayTotal, getWeek } from "@/server/plan";
import type { MealView } from "@/server/planned-meals";
import { dateOf, dayName, type PersonTotal, type WeekData } from "./week-data";

export async function loadWeek(ctx: MemberCtx, day: string, today: string, i18n: I18n): Promise<WeekData> {
  const { locale } = i18n;
  const monday = mondayOf(day);
  const [week, isAnyRecipe] = await Promise.all([getWeek(ctx, day), hasRecipes(ctx)]);
  const withLeftovers = week.days.flatMap(({ meals }) => meals.filter((meal) => meal.type === "recipe" && meal.leftoverTaken > 0));
  const leftovers = await plannedLeftovers(ctx, withLeftovers.map(({ id }) => id));
  const eaten = new Set(week.days.flatMap(({ meals }) => meals.flatMap(({ eaters }) => eaters.map(({ personId }) => personId))));
  const range = (month: "long" | "short") => formatDateRange(dateOf(monday), dateOf(addDays(monday, 6)), locale, { day: "numeric", month });
  return {
    monday,
    today,
    viewerId: ctx.personId,
    title: titleOf(monday, today, i18n),
    range: range("long"),
    shortRange: range("short"),
    // Whoever has left is only named where they ate.
    people: week.people
      .filter(({ id, isRemoved }) => !isRemoved || eaten.has(id))
      .map(({ id, name, isRemoved, goals }) => ({ id, name, isRemoved, goals })),
    days: week.days.map(({ date, meals, totals }) => ({
      date,
      name: dayName(date, i18n),
      short: formatDate(dateOf(date), locale, { weekday: "short" }).replace(".", ""),
      long: formatDate(dateOf(date), locale, { day: "numeric", month: "long" }),
      number: formatDate(dateOf(date), locale, { day: "numeric" }),
      meals: meals.map((meal) => ({ ...meal, leftovers: leftovers.get(meal.id) ?? [] })),
      totals: totals.flatMap((total) => totalOfDay(total, meals)),
    })),
    hasRecipes: isAnyRecipe,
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

function titleOf(monday: string, today: string, { t }: I18n): string {
  const current = mondayOf(today);
  const near = { [addDays(current, -7)]: t.week.last, [current]: t.week.current, [addDays(current, 7)]: t.week.next };
  return near[monday] ?? fill(t.week.number, { number: weekNumber(monday) });
}

/** The first week of a year is the one with its first Thursday. */
function weekNumber(monday: string): number {
  const thursday = addDays(monday, 3);
  return Math.ceil(daysOf(`${thursday.slice(0, 4)}-01-01`, thursday).length / 7);
}
