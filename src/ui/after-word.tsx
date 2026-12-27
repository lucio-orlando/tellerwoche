import type { ReactNode } from "react";

/** A small icon right after a text. An invisible sign keeps it on the line of the last word. */
export function AfterWord({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap text-muted before:content-['\2060']">{children}</span>;
}
