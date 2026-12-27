import type { ReactNode } from "react";

/** A name and its amount stay close enough to belong together on wide screens. */
export default function EarlierListsLayout({ children }: { children: ReactNode }) {
  return <div className="max-w-xl">{children}</div>;
}
