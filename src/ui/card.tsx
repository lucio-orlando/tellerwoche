import type { ReactNode } from "react";

export function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-card border-2 border-rim bg-surface p-5 wide:p-6">{children}</div>;
}
