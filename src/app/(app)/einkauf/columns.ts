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

export type Split = {
  /** The department that ends the first column. */
  last: Section | null;
  /** On wide screens, own items have the left side for themselves until there is a department. */
  isOwnOnLeft: boolean;
};

/**
 * Stays the same for as long as a department is open: if the columns were balanced again with every tick, a whole
 * department could jump to the other side. Own items stay on the right once they are there, also without a department.
 */
export function splitFor(open: Group[], before: Split | null): Split {
  const hasDepartment = open.some(({ key }) => key !== "own");
  if (before && hasDepartment === (before.last !== null)) return before;
  return { last: lastOfFirst(open), isOwnOnLeft: !hasDepartment && before === null };
}

/**
 * Own items show at once, so they stand at the end of the second column, where that moves nothing. They are in there
 * even without a department: in another box, the field below them would lose what somebody is typing.
 */
export function inColumns(groups: Group[], last: Section | null, shop: Section[]): { first: Group[]; second: Group[] } {
  const isInFirst = ({ key }: Group) => key !== "own" && last !== null && shop.indexOf(key) <= shop.indexOf(last);
  return { first: groups.filter(isInFirst), second: groups.filter((group) => !isInFirst(group)) };
}
