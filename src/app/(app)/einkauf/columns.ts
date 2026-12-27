import type { Section } from "@/domain/food";
import type { Layout } from "./rows";

type Group = Layout["open"][number];

/** In lines, of which the heading takes about one. */
const lengthOf = (groups: Group[]) => groups.reduce((sum, { ids }) => sum + ids.length + 1, 0);

/**
 * The department that ends the first of two columns, so that both are about equally long and still in the order of the
 * shop. Null without any department.
 */
export function lastOfFirst(open: Group[]): Section | null {
  let best: { last: Section | null; length: number } = { last: null, length: Infinity };
  for (const [at, { key }] of open.entries()) {
    const length = Math.max(lengthOf(open.slice(0, at + 1)), lengthOf(open.slice(at + 1)));
    if (key !== "own" && length < best.length) best = { last: key, length };
  }
  return best.last;
}

/**
 * Own items show at once, so they stand at the end of the second column, where that moves nothing. Without any
 * department, they have the first one for themselves.
 */
export function inColumns(groups: Group[], last: Section | null, shop: Section[]): { first: Group[]; second: Group[] } {
  const isInFirst = ({ key }: Group) => (key === "own" ? last === null : last !== null && shop.indexOf(key) <= shop.indexOf(last));
  return { first: groups.filter(isInFirst), second: groups.filter((group) => !isInFirst(group)) };
}
