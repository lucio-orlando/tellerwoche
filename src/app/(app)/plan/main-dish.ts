import type { Slot } from "@/domain/meal";
import type { Meal } from "./week-data";

/** Most important first. It is also the order in which a day is planned. */
export const SLOTS_BY_WEIGHT: Slot[] = ["abendessen", "mittagessen", "fruehstueck", "snack"];

/** The meal that stands for its day. One that was skipped only does so if there is no other. */
export function mainDishOf(meals: Meal[]): Meal | undefined {
  const real = meals.filter(({ status }) => status !== "skipped");
  const possible = real.length > 0 ? real : meals;
  const slot = SLOTS_BY_WEIGHT.find((slot) => possible.some((meal) => meal.slot === slot));
  const atThatTime = possible.filter((meal) => meal.slot === slot);
  return atThatTime.find((meal) => "recipeId" in meal) ?? atThatTime[0];
}
