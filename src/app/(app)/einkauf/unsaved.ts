import type { ListItem, ListView } from "@/server/shopping";
import type { ItemOp } from "@/server/shopping-ops";

/** `foodId` finds the item again if the server has put two of the same food together meanwhile. */
export type Waiting = { op: ItemOp; foodId: string | null };

/** The list as it will be once the server has answered these requests, as far as that can be foreseen. */
export function withUnsaved(list: ListView, ops: readonly ItemOp[]): ListView {
  return { ...list, items: ops.reduce((items, op) => after(items, op, list.id), list.items) };
}

function after(items: ListItem[], op: ItemOp, listId: string): ListItem[] {
  switch (op.kind) {
    case "set_state": {
      const { state, grams, at } = op;
      const change = { state, settled: state === "needed" ? null : { by: null, at }, ...(grams !== null && { grams }) };
      return items.map((item) => (op.itemIds.includes(item.id) ? { ...item, ...change } : item));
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
  id, row: id, foodId: null, text, grams: null, section: "sonstiges", state: "needed", origin: "manual", mealIds: [], portions: [],
  atHome: null, isExtra: false, settled: null,
});

/** Whether the list shows what this request asked for. */
export function isMade(op: ItemOp, list: ListView | null): boolean {
  const items = new Map((list?.items ?? []).map((item) => [item.id, item]));
  switch (op.kind) {
    case "set_state": {
      const { state, grams } = op;
      const isSo = (id: string) => {
        const item = items.get(id);
        // One that is open again can have been put together with another one.
        return item ? item.state === state && (grams === null || item.grams === grams) : state === "needed";
      };
      return op.itemIds.every(isSo);
    }
    case "add_manual":
      return items.has(op.itemId);
    case "remove_manual":
      return !items.has(op.itemId);
    default:
      return false;
  }
}

/**
 * The same changes for the items that are on the list now. Taking a tick back can leave the other open item of
 * the same food, and then that one is meant, by all changes that follow. The two trade places, as there can be
 * changes of the other one as well.
 */
export function aimed<T extends Waiting>(waiting: readonly T[], list: ListView): T[] {
  let next = [...waiting];
  let { items } = list;
  for (let i = 0; i < next.length; i++) {
    const { op, foodId } = next[i]!;
    const isThere = op.kind !== "set_state" || foodId === null || items.some(({ id }) => op.itemIds.includes(id));
    const other = isThere ? undefined : items.find((item) => item.foodId === foodId && item.state === "needed");
    if (op.kind === "set_state" && other) {
      const [gone] = op.itemIds;
      next = [...next.slice(0, i), ...next.slice(i).map((one) => traded(one, gone!, other.id))];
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
