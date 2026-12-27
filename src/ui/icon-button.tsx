import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";

const LOOKS = {
  plain: "text-muted hover:text-ink",
  /** With `aria-disabled` it leads no further, but keeps the focus, so that a keyboard does not lose its place. */
  quiet: "bg-quiet text-ink hover:bg-line aria-disabled:pointer-events-none aria-disabled:opacity-40 forced-colors:border-2",
  /** On a day or a picture, where it has to be found whatever the colour is. Dark in both modes. */
  filled:
    "bg-[light-dark(var(--ink),var(--ground))] text-[light-dark(var(--ground),var(--ink))] hover:ring-2 hover:ring-current forced-colors:border-2",
};

type Look = keyof typeof LOOKS;

/** For links that look like an `IconButton`. Its icon has the size `size-5.5`. */
export const iconButtonClass = (look: Look) => `grid size-11 shrink-0 place-items-center rounded-full ${LOOKS[look]}`;

type IconButtonProps = Omit<ComponentProps<"button">, "className" | "children"> & {
  label: string;
  icon: LucideIcon;
  look?: Look;
};

export function IconButton({ label, icon: Icon, look = "plain", ...button }: IconButtonProps) {
  return (
    <button type="button" aria-label={label} className={iconButtonClass(look)} {...button}>
      <Icon className="size-5.5" aria-hidden="true" />
    </button>
  );
}
