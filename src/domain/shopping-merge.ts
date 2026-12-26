import type { Section } from "./food";
import { isNoticeable } from "./grams";

export type Item = {
  id: string;
  /** Null for a line of a recipe that has no food or no weight, and is known by its text only. */
  foodId: string | null;
  text: string;
  /** Null for simply tracked foods and for lines without a weight. */
  grams: number | null;
  /**
   * What the planned meals need of a simply tracked food, whatever is at home. Only to show it: a tick says that
   * the food is there, and no amount. Null for any other item, and if a recipe says no weight.
   */
  plannedGrams: number | null;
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
export type Wanted = Pick<Item, "foodId" | "text" | "grams" | "plannedGrams" | "section" | "mealIds">;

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
  const byId = (a: Item, b: Item) => compare(a.id, b.id);
  const items = existing.filter(({ origin }) => origin === "plan").sort(byId);
  const open = Map.groupBy(items.filter(({ state }) => state === "needed"), keyOf);
  const settled = Map.groupBy([...items, ...settledEarlier].filter(isSettled).sort(byId), keyOf);
  const missing = Map.groupBy(inOrder(wanted), keyOf);

  const merge: Merge = { create: [], update: [], remove: [] };
  for (const key of new Set([...missing.keys(), ...open.keys()])) {
    const wants = stillWanted(missing.get(key) ?? [], settled.get(key) ?? []);
    for (const item of inPlaceFirst(open.get(key) ?? [], wants)) adjust(merge, item, take(wants, item));
    for (const want of wants) {
      merge.create.push({ ...want, state: "needed", origin: "plan", stockChangeId: null });
    }
  }
  return merge;
}

const isSettled = ({ state, origin }: Item) => state !== "needed" && origin === "plan";

/** The stock knows what was bought of a food. For a line without one, only its settled item does. */
function stillWanted(wanted: Wanted[], settled: Item[]): Wanted[] {
  const wants = [...wanted];
  if (!wants[0]?.foodId) {
    for (const item of inPlaceFirst(settled, wants)) take(wants, item);
  } else if (wants.length > 1) {
    throw new Error("A food can be wanted only once");
  }
  return wants;
}

/**
 * Lines of one meal with the same text can be for foods of different sections. Each item stands for the one
 * of its own section as long as there is one, so those that have one choose first.
 */
function inPlaceFirst(items: Item[], wants: Wanted[]): Item[] {
  const isInPlace = ({ section }: Item) => wants.some((want) => want.section === section);
  return [...items.filter(isInPlace), ...items.filter((item) => !isInPlace(item))];
}

/** Removes the one that this item stands for from those that are left. */
function take(wants: Wanted[], { section }: Item): Wanted | undefined {
  const inPlace = wants.findIndex((want) => want.section === section);
  return wants.splice(Math.max(inPlace, 0), 1)[0];
}

function adjust(merge: Merge, item: Item, want: Wanted | undefined): void {
  if (!want) {
    merge.remove.push(item.id);
    return;
  }
  const grams = isSameAmount(item.grams, want.grams) ? item.grams : want.grams;
  const plannedGrams = isSameAmount(item.plannedGrams, want.plannedGrams) ? item.plannedGrams : want.plannedGrams;
  const isSame =
    item.grams === grams &&
    item.plannedGrams === plannedGrams &&
    item.text === want.text &&
    item.section === want.section &&
    String(idsOf(item)) === String(want.mealIds);
  if (!isSame) merge.update.push({ ...item, ...want, grams, plannedGrams });
}

const isSameAmount = (listed: number | null, wanted: number | null): boolean =>
  listed === null || wanted === null ? listed === wanted : !isNoticeable(wanted - listed, wanted);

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
      plannedGrams: want.plannedGrams,
      section: want.section,
      mealIds: idsOf(want),
    }))
    .sort((a, b) => compare(JSON.stringify(a), JSON.stringify(b)));
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
