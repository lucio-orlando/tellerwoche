import type { Section } from "@/domain/food";
import type { ListItem } from "@/server/shopping";

/** One line of the list. Its items are ticked together, and `id` is that of the first. */
export type Row = ListItem & { itemIds: string[] };

/** Own items stand together at the end, right above the field that adds more. */
export type GroupKey = Section | "own";

/** Where each row stands, by its ID. */
export type Layout = { open: { key: GroupKey; ids: string[] }[]; settled: string[] };

export function rowsOf(items: readonly ListItem[]): Row[] {
  return [...groupBy(items, ({ row }) => row).values()].map((same) => ({
    ...same[0]!,
    itemIds: same.map(({ id }) => id),
    mealIds: [...new Set(same.flatMap(({ mealIds }) => mealIds))],
  }));
}

/** In the order of the server, which is that of the shop. What was settled last comes first. */
export function layoutOf(rows: readonly Row[]): Layout {
  const isOpen = ({ state }: Row) => state === "needed";
  const isOwn = ({ origin }: Row) => origin === "manual";
  const open = rows.filter(isOpen);
  const groups = groupBy([...open.filter((row) => !isOwn(row)), ...open.filter(isOwn)], (row): GroupKey => (isOwn(row) ? "own" : row.section));
  const settledAt = ({ settled }: Row) => settled?.at ?? "";
  return {
    open: [...groups].map(([key, group]) => ({ key, ids: idsOf(group) })),
    settled: idsOf(rows.filter((row) => !isOpen(row)).sort((a, b) => settledAt(b).localeCompare(settledAt(a)))),
  };
}

/** The same places, and those of own items that have just been added: nothing stands below them that could move. */
export function withNewcomers(layout: Layout, rows: readonly Row[]): Layout {
  const placed = new Set([...layout.open.flatMap(({ ids }) => ids), ...layout.settled]);
  const added = idsOf(rows.filter(({ id, state, origin }) => origin === "manual" && state === "needed" && !placed.has(id)));
  if (added.length === 0) return layout;
  const own = layout.open.find(({ key }) => key === "own")?.ids ?? [];
  return { ...layout, open: [...layout.open.filter(({ key }) => key !== "own"), { key: "own", ids: [...own, ...added] }] };
}

const idsOf = (rows: readonly Row[]) => rows.map(({ id }) => id);

/** `Map.groupBy` is missing in Safari before 17.4. */
function groupBy<T, K>(all: readonly T[], keyOf: (one: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const one of all) groups.set(keyOf(one), [...(groups.get(keyOf(one)) ?? []), one]);
  return groups;
}
