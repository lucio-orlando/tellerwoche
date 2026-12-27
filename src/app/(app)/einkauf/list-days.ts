import { dateOf, weekdayOf } from "@/domain/dates";
import type { ListMeal } from "@/server/shopping";
import type { Row } from "./rows";

/** The days of the meals that a row is needed for, each once and in order. None for an own item. */
export function daysOfRow({ mealIds }: Row, meals: ListMeal[]): string[] {
  return inOrder(meals.filter(({ id }) => mealIds.includes(id)).map(({ date }) => date));
}

/** The days for which something is still missing. */
export const openDays = (rows: Row[], meals: ListMeal[]): string[] =>
  inOrder(rows.filter(({ state }) => state === "needed").flatMap((row) => daysOfRow(row, meals)));

/** Whether a day of the week is there twice, so that its name alone does not say which one is meant. */
export function needsDate(days: string[]): boolean {
  const all = new Set(days);
  return new Set([...all].map((day) => weekdayOf(dateOf(day)))).size < all.size;
}

const inOrder = (days: string[]): string[] => [...new Set(days)].sort();
