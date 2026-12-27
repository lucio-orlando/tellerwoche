import { useState } from "react";
import type { Section } from "@/domain/food";
import { inColumns, lastOfFirst } from "./columns";
import type { Layout } from "./rows";

/**
 * Which departments stand in which of the two columns of a wide screen. That is settled once, for as long as the page is
 * open: if they were balanced again with every tick, a whole department could jump to the other side.
 */
export function useColumns(open: Layout["open"], shop: Section[]) {
  const [last, setLast] = useState(() => lastOfFirst(open));
  if (last === null && open.some(({ key }) => key !== "own")) setLast(lastOfFirst(open));
  return (groups: Layout["open"]) => inColumns(groups, last, shop);
}
