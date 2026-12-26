import { addDays, type MEAL_ENDS } from "./dates";
import { addTotals, type Total } from "./nutrition";
import { apportion, type Portions, WHOLE } from "./portions";

/** In the order of the day. */
export const SLOTS = [
  "fruehstueck", "mittagessen", "snack", "abendessen",
] as const satisfies readonly (keyof typeof MEAL_ENDS)[];
export type Slot = (typeof SLOTS)[number];

/** A plan further away than this many days is a typing mistake. */
export const PLANNED_DAYS = 366;
export const isPlannable = (date: string, today: string): boolean =>
  date >= addDays(today, -PLANNED_DAYS) && date <= addDays(today, PLANNED_DAYS);

/** Around one table, guests included. The app is for households. */
export const MAX_PEOPLE = 100;

/** What one person can eat of a single food at once. */
export const MAX_GRAMS = 10_000;

export const MEAL_TYPES = ["recipe", "food", "leftover", "note"] as const;

/** Only planned meals can be changed. The others are over, and their figures stay as they were. */
export const MEAL_STATUSES = ["planned", "cooked", "skipped"] as const;
export type MealStatus = (typeof MEAL_STATUSES)[number];

/** What each person gets of a meal, by their ID. Whoever eats it without an entry eats something unknown. */
export type MealFigures = Record<string, Total>;

/**
 * What is stored of a cooked meal. `pot` is everything in the pot of a dish, so that what is left over keeps its
 * figures too, however the recipe is cooked the next time. It stands beside the IDs of people, which are UUIDs.
 * Dishes from before the app kept it have none.
 */
export type MealSnapshot = MealFigures & { pot?: Total };

type CountedMeal = { status: MealStatus; eaters: { personId: string }[]; figures: MealFigures };

/** What a person is planned to eat, and how many of their meals nobody knows the values of. */
export function dayTotalOf(meals: readonly CountedMeal[], personId: string): { total: Total; uncounted: number } {
  const eaten = meals.filter(({ status, eaters }) => status !== "skipped" && eaters.some((eater) => eater.personId === personId));
  const known = eaten.flatMap(({ figures }) => figures[personId] ?? []);
  return { total: addTotals(known), uncounted: eaten.length - known.length };
}

/**
 * Makes sure that a suggested split leaves over what is already planned as leftovers. If it does not,
 * everybody at the table gets less by the same factor.
 */
export function keepLeftovers(portions: Portions<Record<string, number>>, taken: number): Portions<Record<string, number>> {
  return portions.leftoverShare >= taken ? portions : withLeftoverShare(portions, taken);
}

/**
 * The same split with another part left over: everybody at the table gets more or less by the same factor.
 * Somebody has to have eaten of it.
 */
export function withLeftoverShare(portions: Portions<Record<string, number>>, wanted: number): Portions<Record<string, number>> {
  const { shares, guestShare, leftoverShare } = portions;
  const people = Object.keys(shares);
  const [before, after] = [WHOLE - leftoverShare, WHOLE - wanted];
  const atTable = [...Object.values(shares), guestShare].map((share) => share * after);
  const parts = apportion([...atTable, wanted * before], WHOLE * before);
  return {
    shares: Object.fromEntries(people.map((personId, i) => [personId, parts[i]!])),
    guestShare: parts[people.length]!,
    leftoverShare: parts[people.length + 1]!,
  };
}
