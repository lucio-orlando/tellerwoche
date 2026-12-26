import type { ComponentProps } from "react";

/** The name of a list, right above its card and in line with its edge. */
export function ListHeading(heading: Omit<ComponentProps<"h2">, "className">) {
  return <h2 className="mb-2 text-base text-ink outline-none" {...heading} />;
}
