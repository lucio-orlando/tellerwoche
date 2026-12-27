import type { ComponentProps } from "react";

/** Forced colours take the surface of a button away, and only a border is left to show it. */
const VARIANTS = {
  primary: "bg-ink font-bold text-ground hover:bg-ink/85 forced-colors:border-2",
  /** What stands beside the main one. */
  secondary: "bg-quiet font-semibold text-ink hover:bg-line forced-colors:border-2",
  /** Only inside a question. What opens it on an ordinary page is `dangerQuiet`. */
  danger: "bg-danger font-bold text-on-danger hover:bg-danger/90 forced-colors:border-2",
  dangerQuiet: "bg-quiet font-semibold text-danger hover:bg-line forced-colors:border-2",
  /** The main one on an area of a day, in the two colours of that day, but swapped. */
  day: "bg-on-day font-bold text-day hover:ring-2 hover:ring-on-day forced-colors:border-2",
  /** Beside it. An edge on every side of the words, as nothing on a day is see-through. */
  dayQuiet: "border-[2.5px] border-on-day font-semibold text-on-day hover:ring-2 hover:ring-on-day",
};

type Variant = keyof typeof VARIANTS;

/**
 * For links that look like a button. Around the words, nothing grows with large text on a small phone: they need the
 * room. An icon without words to be seen beside it does. Nothing is narrower than high, so with `px-0!` an icon alone
 * lies in a circle.
 */
export const buttonClass = (variant: Variant = "primary") =>
  `inline-flex min-h-13 min-w-13 items-center justify-center gap-[min(0.5rem,2.5vw)] rounded-full px-[min(1.375rem,5.5vw)] py-2 text-center wrap-break-word transition-colors disabled:pointer-events-none disabled:opacity-60 aria-disabled:opacity-60 [&>svg:not(:has(+.sr-only))]:max-w-[6.25vw] ${VARIANTS[variant]}`;

export function Button({ variant, ...button }: Omit<ComponentProps<"button">, "className"> & { variant?: Variant }) {
  return <button type="button" className={buttonClass(variant)} {...button} />;
}
