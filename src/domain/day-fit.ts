import { type Slot, SLOTS } from "./meal";
import { addTotals, type Macros, type Total } from "./nutrition";
import { personTotal, suggestShares } from "./portions";

// Whether a recipe brings the people who eat it close to their goals for the day.

/** Goals of 0 count as none, as they do when a dish is divided. */
type Goals = { [K in keyof Macros]: number | null };

/** The day of somebody who eats, without the meal that is being chosen. */
export type DayOf = {
  personId: string;
  /** Null if they are hidden from whoever is asking, and then so is `planned`. */
  goals: Goals | null;
  planned: Total | null;
  /** So many of their meals have no known values. */
  uncounted: number;
  /** See `isLastBigMeal`. */
  isLast: boolean;
};

/** Who eats, and which part of a dish each of them gets. It is the same for every recipe. */
export type Table = { days: DayOf[]; shares: Record<string, number>; servingsToCook: number };

/** How far off a day may be. Energy is what people plan by, and the rest varies more from day to day. */
const TOLERANCE: Macros = { kcal: 0.1, protein: 0.2, fat: 0.2, carbs: 0.2 };
const NUTRIENTS = Object.keys(TOLERANCE) as (keyof Macros)[];
const BIG_MEALS: readonly Slot[] = ["mittagessen", "abendessen"];

const hasGoals = (goals: Goals | null): goals is Goals => goals !== null && NUTRIENTS.some((name) => (goals[name] ?? 0) > 0);

/** Too much is as far away as too little. */
export const isNear = (eaten: Macros, goals: Goals): boolean =>
  NUTRIENTS.every((name) => {
    const goal = goals[name] ?? 0;
    return goal === 0 || Math.abs(eaten[name] - goal) <= goal * TOLERANCE[name];
  });

/** Before lunch and dinner are planned, a day that already comes close to the goals would end far above them. */
export const isLastBigMeal = (slot: Slot, planned: readonly Slot[]): boolean =>
  BIG_MEALS.every((meal) => SLOTS.indexOf(meal) <= SLOTS.indexOf(slot) || planned.includes(meal));

/**
 * Divides the dish as the app does, unless somebody has done it by hand. Whoever hides their goals counts like
 * somebody without any, or the others could tell from the suggestions what the goals are.
 */
export function tableOf(
  days: DayOf[],
  { servingsToCook, guests, shares }: { servingsToCook: number; guests: number; shares?: Record<string, number> },
): Table {
  const eaters = days.map(({ personId, goals }) => ({ personId, kcalGoal: goals?.kcal ?? null }));
  return { days, servingsToCook, shares: shares ?? suggestShares({ eaters, guests, servingsToCook }).shares };
}

/**
 * The people whose day the recipe completes: everybody with goals that may be seen. Null if there is nobody, if
 * one of them stays far from theirs, or if anything about their day is not known.
 */
export function fitsDay(recipe: { total: Total; servings: number }, { days, shares, servingsToCook }: Table): string[] | null {
  const judged = days.filter(({ goals }) => hasGoals(goals));
  const isGood = ({ personId, goals, planned, uncounted, isLast }: DayOf) => {
    if (!isLast || uncounted > 0 || !planned) return false;
    const own = personTotal(recipe.total, recipe.servings, servingsToCook, shares[personId] ?? 0);
    const { macros, missing } = addTotals([planned, own]);
    return missing === 0 && isNear(macros, goals!);
  };
  return judged.length > 0 && judged.every(isGood) ? judged.map(({ personId }) => personId) : null;
}
