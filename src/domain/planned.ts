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

type MealTime = Pick<PlannedLine, "date" | "slot">;

/** What a meal has used of a food: a row for the ledger, with the meal and the food it belongs to. */
export type Deduction = LedgerEntry & { mealId: string; foodId: string };

/**
 * Whether a planned meal counts as eaten, which is from its usual end on. Its status only changes when the
 * day is over; until then its ingredients are neither needed any more nor in stock.
 */
export const isOver = (meal: MealTime, now: Date): boolean => endOf(meal) <= now;

const endOf = ({ date, slot }: MealTime) => timeInZurich(date, MEAL_ENDS[slot]);

/**
 * What the meals that are over have used, one row per meal and food. `currentStock` needs these rows beside
 * those of the ledger, as long as the meals are not settled; settling them writes the same rows.
 */
export function deductionsOf(planned: readonly PlannedLine[], now: Date): Deduction[] {
  const used = planned.flatMap(({ food, grams, ...meal }) =>
    food?.tracking === "amount" && grams && isOver(meal, now) ? [{ ...meal, foodId: food.id, grams }] : [],
  );
  const byMealAndFood = Map.groupBy(used, ({ mealId, foodId }) => JSON.stringify([mealId, foodId]));
  return [...byMealAndFood.values()].map((lines) => {
    const [{ mealId, foodId }] = lines;
    return {
      mealId,
      foodId,
      // It will be written after everything that is in the ledger now.
      seq: Number.MAX_SAFE_INTEGER,
      at: endOf(lines[0]),
      mode: "delta",
      grams: sumGrams(lines.map(({ grams }) => -grams)),
      state: null,
      reason: "cooked",
      voidedAt: null,
    };
  });
}
