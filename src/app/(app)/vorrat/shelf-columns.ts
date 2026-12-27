import type { Section } from "@/domain/food";
import type { Group } from "./pantry-data";

/** In rows, of which a heading takes about one. */
const lengthOf = (groups: Group[]) => groups.reduce((sum, { foods }) => sum + foods.length + 1, 0);

/**
 * The section that ends the first of two columns, so that both are about equally long and still in the order of the
 * shop. What runs out stands above it, with `low` foods. Null without any section.
 */
export function endOfFirst(low: number, groups: Group[]): Section | null {
  const above = low > 0 ? low + 1 : 0;
  let best: { end: Section | null; length: number } = { end: null, length: Infinity };
  for (const [at, { section }] of groups.entries()) {
    const length = Math.max(above + lengthOf(groups.slice(0, at + 1)), lengthOf(groups.slice(at + 1)));
    if (length < best.length) best = { end: section, length };
  }
  return best.end;
}
