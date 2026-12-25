import type { ReactNode } from "react";
import { Plate } from "./plate";

type EmptyStateProps = {
  title: string;
  text: string;
  /** "h1" where nothing else names the page. */
  heading?: "h1" | "h2";
  /** The way on, such as a button. */
  children?: ReactNode;
};

/** An empty plate, and what to do about it. */
export function EmptyState({ title, text, heading: Heading = "h2", children }: EmptyStateProps) {
  return (
    <div className="grid justify-items-center gap-2 px-2 py-6 text-center">
      <Plate className="mb-4 size-28 rounded-full bg-plate p-0.5 text-rim" />
      <Heading className="text-lg">{title}</Heading>
      <p className="max-w-sm text-balance text-muted">{text}</p>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
