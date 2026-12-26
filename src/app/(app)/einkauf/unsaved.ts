import type { ListItem, ListView } from "@/server/shopping";
import type { ItemOp } from "@/server/shopping-ops";

/**
 * `foodId` finds the item again if the server has put two of the same food together meanwhile, on the list with
 * the ID `listId`, which was on the screen then.
 */
export type Waiting = { op: ItemOp; foodId: string | null; listId: string | null };

/** The list as it will be once the server has answered these requests, as far as that can be foreseen. */
export function withUnsaved(list: ListView, ops: readonly ItemOp[]): ListView {
  return { ...list, items: ops.reduce((items, op) => after(items, op, list.id), list.items) };
}

function after(items: ListItem[], op: ItemOp, listId: string): ListItem[] {
  switch (op.kind) {
    case "set_state": {
      const { state, grams, at } = op;
      const settled = state === "needed" ? null : { by: null, at };
      const change = { state, ...(grams !== null && { grams }) };
      // Another amount is still the purchase of whoever has ticked it.
      const changed = (item: ListItem) => ({ ...item, ...change, settled: item.state === state ? item.settled : settled });
      return items.map((item) => (op.itemIds.includes(item.id) ? changed(item) : item));
    }
    case "add_manual": {
      // The server may have it already, while its answer is still on the way.
      const isNew = op.listId === listId && !items.some(({ id }) => id === op.itemId);
      return isNew ? [...items, ownItem(op.itemId, op.text)] : items;
    }
    case "remove_manual":
      return items.filter(({ id }) => id !== op.itemId);
    default:
      return items;
  }
}

const ownItem = (id: string, text: string): ListItem => ({
  id, row: id, foodId: null, text, grams: null, plannedGrams: null, section: "sonstiges", state: "needed", origin: "manual", mealIds: [], portions: [],
  atHome: null, isExtra: false, settled: null, isCorrected: false,
});

/** Whether the list shows what this request asked for. A new list says nothing about what is missing on it. */
export function isMade({ op, listId }: Waiting, list: ListView | null): boolean {
  const isSameList = list?.id === listId;
  const items = new Map((list?.items ?? []).map((item) => [item.id, item]));
  switch (op.kind) {
    case "set_state": {
      const { state, grams } = op;
      const isSo = (id: string) => {
        const item = items.get(id);
        // One that is open again can have been put together with another one.
        return item ? item.state === state && (grams === null || item.grams === grams) : isSameList && state === "needed";
      };
      return op.itemIds.every(isSo);
    }
    case "add_manual":
      return items.has(op.itemId);
    case "remove_manual":
      return isSameList && !items.has(op.itemId);
    default:
      return false;
  }
}

/**
 * The same changes for the items that are on the list now. Taking a tick back can leave the other open item of
 * the same food, and then that one is meant, by all changes that follow. The two trade places, as there can be
 * changes of the other one as well. If there is no such item yet, the answer to an earlier change may bring it.
 *
 * On a new list, the same food is another item: a purchase of the old list can only be taken back there, and the
 * server knows where the rest belongs.
 */
export function aimed<T extends Waiting>(waiting: readonly T[], list: ListView): T[] {
  let next = [...waiting];
  let { items } = list;
  const missing = new Set<string>();
  for (let i = 0; i < next.length; i++) {
    const { op, foodId, listId } = next[i]!;
    // Only lines without a food have several items.
    const id = op.kind === "set_state" && foodId !== null && listId === list.id ? op.itemIds[0]! : null;
    if (id !== null && !missing.has(id) && !items.some((item) => item.id === id)) {
      const other = items.find((item) => item.foodId === foodId && item.state === "needed");
      if (other) next = next.map((one, at) => (at < i ? one : traded(one, id, other.id)));
      else missing.add(id);
    }
    items = after(items, next[i]!.op, list.id);
  }
  return next;
}

function traded<T extends Waiting>(waiting: T, one: string, other: string): T {
  const { op } = waiting;
  if (op.kind !== "set_state") return waiting;
  const itemIds = op.itemIds.map((id) => (id === one ? other : id === other ? one : id));
  return { ...waiting, op: { ...op, itemIds } };
}
