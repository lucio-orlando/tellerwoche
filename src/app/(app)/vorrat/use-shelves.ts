import { useState } from "react";
import type { Section } from "@/domain/food";
import type { StockState } from "@/domain/stock";
import type { PantryFood } from "@/server/pantry";
import { useSections } from "../sections";
import { arrange, type Group, type Place, stateOfStock } from "./pantry-data";
import { endOfFirst } from "./shelf-columns";
import { useStock } from "./stock-provider";

/** Which of the lists below the others are open. */
export type Folds = { unclear: boolean; gone: boolean };

const PLACES: Record<StockState, Place> = { have: "there", low: "low", out: "gone" };

/** How the list is arranged. It belongs to the page, so that a search in between moves and closes nothing. */
export function useShelves(foods: PantryFood[]) {
  const order = useSections().map(({ section }) => section);
  // With nothing else to see, the unclear foods are open.
  const [open, setOpen] = useState<Folds>(() => ({ unclear: foods.every((food) => ["unclear", "gone"].includes(stateOfStock(food))), gone: false }));
  // Where those stay that somebody has changed in the list since the page was opened.
  const [kept, setKept] = useState<ReadonlyMap<string, Place>>(new Map());
  const { taps } = useStock();
  // What is said counts at once, so that nothing moves when the answer comes.
  const said = [...taps].map(([id, { said }]) => [id, PLACES[said.state]] as const);
  const places = new Map([...said, ...kept]);
  const arranged = arrange(foods, order, places);
  const isInFirst = useColumns(arranged.low.length, arranged.groups, order);
  return {
    shelves: { ...arranged, isInFirst, open, onFold: (fold: Partial<Folds>) => setOpen((before) => ({ ...before, ...fold })) },
    /** Before a food in the list changes, so that no row jumps under the finger. */
    keep: ({ id }: PantryFood) => {
      const food = foods.find((food) => food.id === id);
      if (food) setKept((before) => new Map(before).set(id, places.get(id) ?? stateOfStock(food)));
    },
    /** The food goes to where it belongs, now and with every answer. */
    letGo: ({ id }: PantryFood) => setKept((before) => new Map([...before].filter(([kept]) => kept !== id))),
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
