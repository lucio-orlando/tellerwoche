import type { ListItem, ListView } from "@/server/shopping";
import type { ItemOp } from "@/server/shopping-ops";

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
