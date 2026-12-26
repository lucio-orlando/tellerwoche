import { addDays, daysOf, mondayOf } from "./dates";

/** With fewer days left in the week, somebody shops for the next one as well. */
const SHORT_WEEK_DAYS = 3;

/**
 * Up to when a list most likely goes that covers `from`: to the last planned meal of the week, or to its
 * Sunday if there is none. `mealDays` can be in any order and also hold days outside.
 */
export function suggestedEnd(mealDays: readonly string[], from: string): string {
  const sunday = addDays(mondayOf(from), 6);
  const end = daysOf(from, sunday).length > SHORT_WEEK_DAYS ? sunday : addDays(sunday, 7);
  return mealDays.filter((day) => day >= from && day <= end).sort().at(-1) ?? end;
}

/** A list further ahead is a typing mistake, and nobody buys food for so long. */
const MAX_DAYS_AHEAD = 56;

/** A last day that a list can have: not before today, and not before `first`, where the list begins. */
export const isPossibleEnd = (day: string, today: string, first = today): boolean =>
  day >= today && day >= first && day <= addDays(today, MAX_DAYS_AHEAD);
