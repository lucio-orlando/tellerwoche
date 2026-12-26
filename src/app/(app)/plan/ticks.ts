import { chosenOf, type Offer, startsTicked } from "@/domain/taking-over";

// Which meals of an earlier week somebody wants, while they are choosing.

/**
 * What somebody has decided, by meal and by how many others are in its place. If there are more by now, nobody has
 * decided anything about that. Everything else is as it starts.
 */
export type Ticks = ReadonlyMap<string, boolean>;

const keyOf = ({ id, beside }: Offer) => `${id} ${beside}`;

/** The IDs of the meals that will be taken over. */
export function chosenNow(meals: readonly Offer[], ticks: Ticks): Set<string> {
  const ticked = new Set(meals.filter((meal) => ticks.get(keyOf(meal)) ?? startsTicked(meal)).map(({ id }) => id));
  return new Set(chosenOf(meals, ticked).map(({ id }) => id));
}

/** Ticks these meals, or none of them. */
export function tick(ticks: Ticks, meals: readonly Offer[], isTicked: boolean): Ticks {
  const next = new Map(ticks);
  for (const meal of meals) {
    if (startsTicked(meal) === isTicked) next.delete(keyOf(meal));
    else next.set(keyOf(meal), isTicked);
  }
  return next;
}

/** Whether a leftover waits for its dish, which nobody has ticked. */
export const isWaiting = ({ dishId, obstacle }: Offer, chosen: ReadonlySet<string>): boolean => !obstacle && dishId !== null && !chosen.has(dishId);

/** How much of a day is ticked. "nothing" if there is nothing to tick. */
export function dayState(meals: readonly Offer[], chosen: ReadonlySet<string>): "all" | "some" | "none" | "nothing" {
  const free = meals.filter((meal) => !meal.obstacle && !isWaiting(meal, chosen));
  if (free.length === 0) return "nothing";
  const count = free.filter(({ id }) => chosen.has(id)).length;
  if (count === 0) return "none";
  return count === free.length ? "all" : "some";
}
