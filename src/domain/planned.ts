import { MEAL_ENDS, timeInZurich } from "./dates";
import type { Section, Tracking } from "./food";
import { sumGrams } from "./grams";
import type { LedgerEntry } from "./stock";

/** A food as the household sees it, with its own name, section and tracking. */
export type ListedFood = { id: string; name: string; section: Section; tracking: Tracking };

/** One ingredient of a meal with the status `planned`, scaled to the servings to cook. */
export type PlannedLine = {
  mealId: string;
  date: string;
  slot: keyof typeof MEAL_ENDS;
  food: ListedFood | null;
  /** The line as it stands in the recipe. */
  text: string;
  grams: number | null;
};

export type MealTime = Pick<PlannedLine, "date" | "slot">;

/** What a meal has used of a food: a row for the ledger, with the meal and the food it belongs to. */
export type Deduction = LedgerEntry & { mealId: string; foodId: string };

/**
 * Whether a planned meal counts as eaten, which is from its usual end on. Its status only changes when the
 * day is over; until then its ingredients are neither needed any more nor in stock.
 */
export const isOver = (meal: MealTime, now: Date): boolean => endOf(meal) <= now;

const endOf = ({ date, slot }: MealTime) => timeInZurich(date, MEAL_ENDS[slot]);

/** When the first of these meals that is not over yet needs its food. Null without any. */
export function neededAt(meals: readonly MealTime[], now: Date): Date | null {
  const ends = meals.map((meal) => endOf(meal).getTime()).filter((end) => end > now.getTime());
  return ends.length > 0 ? new Date(Math.min(...ends)) : null;
}

/** When a meal has used its food that is marked as cooked at this moment: at its usual end, or now if that is still to come. */
export const usedAt = (meal: MealTime, cookedAt: Date): Date => (isOver(meal, cookedAt) ? endOf(meal) : cookedAt);

/**
 * What the meals that are over have used, one row per meal and food. `currentStock` needs these rows beside
 * those of the ledger, as long as the meals are not settled; settling them writes the same rows.
 */
export const deductionsOf = (planned: readonly PlannedLine[], now: Date): Deduction[] =>
  cookedNow(planned.filter((line) => isOver(line, now)), now);

/**
 * What meals have used that somebody marks as cooked now, given all their lines. If that is before the usual
 * end, it counts from now on, so that a check right after cooking has already seen it.
 */
export function cookedNow(lines: readonly PlannedLine[], now: Date): Deduction[] {
  const used = lines.flatMap(({ food, grams, ...meal }) =>
    food?.tracking === "amount" && grams ? [{ ...meal, foodId: food.id, grams }] : [],
  );
  const byMealAndFood = Map.groupBy(used, ({ mealId, foodId }) => JSON.stringify([mealId, foodId]));
  return [...byMealAndFood.values()].map((same) => {
    const first = same[0]!;
    return {
      mealId: first.mealId,
      foodId: first.foodId,
      // It will be written after everything that is in the ledger now.
      seq: Number.MAX_SAFE_INTEGER,
      at: usedAt(first, now),
      mode: "delta",
      grams: sumGrams(same.map(({ grams }) => -grams)),
      state: null,
      reason: "cooked",
      voidedAt: null,
    };
  });
}
