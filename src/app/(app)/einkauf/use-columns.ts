import { useState } from "react";
import type { Section } from "@/domain/food";
import { inColumns, splitFor } from "./columns";
import type { Layout } from "./rows";

/** What stands in which of the two columns of a wide screen, see `splitFor`. */
export function useColumns(open: Layout["open"], shop: Section[]) {
  const [before, setSplit] = useState(() => splitFor(open, null));
  const split = splitFor(open, before);
  if (split !== before) setSplit(split);
  return { isOwnOnLeft: split.isOwnOnLeft, inColumns: (groups: Layout["open"]) => inColumns(groups, split.last, shop) };
}
