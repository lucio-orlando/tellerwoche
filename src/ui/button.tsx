import type { ComponentProps } from "react";

const VARIANTS = {
  primary: "bg-enamel text-on-enamel hover:bg-enamel-strong",
  secondary: "border-2 border-enamel text-enamel hover:bg-enamel-soft",
  /** Only inside a question. What opens it on an ordinary page is `dangerQuiet`. */
  danger: "bg-danger text-on-danger hover:bg-danger-strong",
  dangerQuiet: "border-2 border-danger text-danger hover:bg-danger-soft",
};

type Variant = keyof typeof VARIANTS;

/** For links that look like a button. */
export const buttonClass = (variant: Variant = "primary") =>
  `inline-flex min-h-12 items-center justify-center gap-2 rounded-control px-[min(1.25rem,5.5vw)] py-2 text-center font-semibold wrap-break-word transition-colors disabled:pointer-events-none disabled:opacity-60 aria-disabled:opacity-60 ${VARIANTS[variant]}`;

export function Button({ variant, ...button }: Omit<ComponentProps<"button">, "className"> & { variant?: Variant }) {
  return <button type="button" className={buttonClass(variant)} {...button} />;
}
