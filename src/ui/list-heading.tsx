import type { ComponentProps } from "react";

/** The name of a group of rows, right above them and in line with their words. */
export function ListHeading(heading: Omit<ComponentProps<"h2">, "className">) {
  return <h2 className="mb-1 text-sm font-bold tracking-normal text-muted outline-none" {...heading} />;
}
