import type { Section } from "./food";
import { isNoticeable } from "./grams";

export type Item = {
  id: string;
  /** Null for a line of a recipe that has no food or no weight, and is known by its text only. */
  foodId: string | null;
  text: string;
  /** Null for simply tracked foods and for lines without a weight. */
  grams: number | null;
  section: Section;
  /** `have` and `bought` are settled: somebody has decided, and no plan changes that. */
  state: "needed" | "have" | "bought";
  origin: "plan" | "manual";
  stockChangeId: string | null;
  mealIds: string[];
};

/**
 * What still has to be bought.
 *
 * A food appears once, with everything that is still missing AFTER the stock is taken off. It is not the
 * whole need: marking an item bought raises the stock, so what was bought is already taken off, and
 * `mergeItems` never takes it off again. `grams` is above 0, or null for a simply tracked food.
 *
 * A line without a food or weight has `foodId` null, `grams` null and exactly one meal, and appears as
 * often as it is planned.
 */
export type Wanted = Pick<Item, "foodId" | "text" | "grams" | "section" | "mealIds">;

/** `update` holds whole items as they are afterwards, `remove` holds IDs. */
export type Merge = { create: Omit<Item, "id">[]; update: Item[]; remove: string[] };

/**
 * The changes that bring the open items of the plan in line with what is wanted. Settled and manual items
 * are never among them. The same input in another order gives the same result, and merging again after the
 * changes are made gives none.
 *
 * `settledEarlier` are items of earlier lists. No stock knows that a line without a food was bought, so
 * without them it would be on every new list again until its meal is over.
 */
export function mergeItems(
  existing: readonly Item[],
  wanted: readonly Wanted[],
  settledEarlier: readonly Item[],
): Merge {
  // Everything is sorted first, so the order of the input never decides.
  const items = existing.filter(({ origin }) => origin === "plan").sort((a, b) => compare(a.id, b.id));
  const open = Map.groupBy(items.filter(({ state }) => state === "needed"), keyOf);
  const settled = Map.groupBy([...items, ...settledEarlier].filter(isSettled), keyOf);
  const missing = Map.groupBy(inOrder(wanted), keyOf);

  const merge: Merge = { create: [], update: [], remove: [] };
  for (const key of new Set([...missing.keys(), ...open.keys()])) {
    const wants = stillWanted(missing.get(key) ?? [], settled.get(key)?.length ?? 0);
    const there = open.get(key) ?? [];
    for (const [i, item] of there.entries()) adjust(merge, item, wants[i]);
    for (const want of wants.slice(there.length)) {
      merge.create.push({ ...want, state: "needed", origin: "plan", stockChangeId: null });
    }
  }
  return merge;
}

const isSettled = ({ state, origin }: Item) => state !== "needed" && origin === "plan";

/** The stock knows what was bought of a food. For a line without one, only its settled item does. */
function stillWanted(wants: Wanted[], settledCount: number): Wanted[] {
  if (!wants[0]?.foodId) return wants.slice(settledCount);
  if (wants.length > 1) throw new Error("A food can be wanted only once");
  return wants;
}

function adjust(merge: Merge, item: Item, want: Wanted | undefined): void {
  if (!want) {
    merge.remove.push(item.id);
    return;
  }
  const grams = isSameAmount(item.grams, want.grams) ? item.grams : want.grams;
  const isSame =
    item.grams === grams &&
    item.text === want.text &&
    item.section === want.section &&
    String(idsOf(item)) === String(want.mealIds);
  if (!isSame) merge.update.push({ ...item, ...want, grams });
}

// Closer than what counts as missing, so that nothing is short after the item is bought.
const isSameAmount = (listed: number | null, wanted: number | null): boolean =>
  listed === null || wanted === null ? listed === wanted : !isNoticeable(wanted - listed, wanted, 0.01);

/** Items with the same key stand for the same thing. */
const keyOf = (item: Wanted) => item.foodId ?? JSON.stringify([item.text, idsOf(item)]);

const idsOf = ({ mealIds }: Wanted) => [...new Set(mealIds)].sort();

function inOrder(wanted: readonly Wanted[]): Wanted[] {
  return wanted
    .filter(({ grams }) => grams !== 0)
    .map((want) => ({
      foodId: want.foodId,
      text: want.text,
      grams: want.grams,
      section: want.section,
      mealIds: idsOf(want),
    }))
    .sort((a, b) => compare(JSON.stringify(a), JSON.stringify(b)));
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
