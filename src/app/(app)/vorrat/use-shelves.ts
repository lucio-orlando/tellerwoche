import { useState } from "react";
import type { Section } from "@/domain/food";
import type { PantryFood } from "@/server/pantry";
import { useSections } from "../sections";
import { arrange, type Group, type Place, stateOfStock } from "./pantry-data";
import { endOfFirst } from "./shelf-columns";

/** Which of the lists below the others are open. */
export type Folds = { unclear: boolean; gone: boolean };

/** How the list is arranged. It belongs to the page, so that a search in between moves and closes nothing. */
export function useShelves(foods: PantryFood[]) {
  const order = useSections().map(({ section }) => section);
  // With nothing else to see, the unclear foods are open.
  const [open, setOpen] = useState<Folds>(() => ({ unclear: foods.every((food) => ["unclear", "gone"].includes(stateOfStock(food))), gone: false }));
  // Where those stay that somebody has changed since the page was opened.
  const [kept, setKept] = useState<ReadonlyMap<string, Place>>(new Map());
  const arranged = arrange(foods, order, kept);
  const isInFirst = useColumns(arranged.low.length, arranged.groups, order);
  return {
    shelves: { ...arranged, isInFirst, open, onFold: (fold: Partial<Folds>) => setOpen((before) => ({ ...before, ...fold })) },
    /** Before a food changes, so that no row jumps under the finger. One that is only being added has no place yet. */
    keep: ({ id }: PantryFood) => {
      const food = foods.find((food) => food.id === id);
      if (food) setKept((before) => (before.has(id) ? before : new Map(before).set(id, stateOfStock(food))));
    },
  };
}

/**
 * Which sections stand in the first of the two columns of a wide screen. That is settled once: if they were balanced
 * again with every change, a whole section could jump to the other side.
 */
function useColumns(low: number, groups: Group[], order: Section[]): (group: Group) => boolean {
  const [end, setEnd] = useState(() => endOfFirst(low, groups));
  if (end === null && groups.length > 0) setEnd(endOfFirst(low, groups));
  return ({ section }) => end !== null && order.indexOf(section) <= order.indexOf(end);
}
