import type { ReactNode } from "react";

/** With large text, the space at its sides stays small on a small phone. */
export function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-field border-2 border-line bg-ground px-[min(1.25rem,6.25vw)] py-5 wide:p-6">{children}</div>;
}
