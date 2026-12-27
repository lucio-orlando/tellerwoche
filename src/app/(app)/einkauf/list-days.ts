import { dateOf, daysOf, weekdayOf } from "@/domain/dates";
import type { ListMeal, ListView } from "@/server/shopping";
import type { Row } from "./rows";

/** The days of the meals that a row is needed for, each once and in order. None for an own item. */
export function daysOfRow({ mealIds }: Row, meals: ListMeal[]): string[] {
  return inOrder(meals.filter(({ id }) => mealIds.includes(id)).map(({ date }) => date));
}

/** The days for which something is still missing. */
export const openDays = (rows: Row[], meals: ListMeal[]): string[] =>
  inOrder(rows.filter(({ state }) => state === "needed").flatMap((row) => daysOfRow(row, meals)));

/** All that a day on the list can mean: those it is still for, and those of its meals, which can be over. */
export const coveredDays = ({ startDate, endDate }: Pick<ListView, "startDate" | "endDate">, meals: ListMeal[], today: string): string[] => [
  ...daysOf(startDate > today ? startDate : today, endDate),
  ...meals.map(({ date }) => date),
];

/** Whether somebody could take the last day for another one. A list can begin after today, but whoever reads a day counts from today. */
export const endNeedsDate = (endDate: string, today: string): boolean => endDate < today || needsDate(daysOf(today, endDate));

/** Whether a day of the week is there twice, so that its name alone does not say which one is meant. */
export function needsDate(days: string[]): boolean {
  const all = new Set(days);
  return new Set([...all].map((day) => weekdayOf(dateOf(day)))).size < all.size;
}

const inOrder = (days: string[]): string[] => [...new Set(days)].sort();
