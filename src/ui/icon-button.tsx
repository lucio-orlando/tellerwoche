import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";

const LOOKS = {
  plain: "text-muted hover:text-ink",
  quiet: "bg-quiet text-ink hover:bg-line forced-colors:border-2",
  /** On a day or a picture, where it has to be found whatever the colour is. Dark in both modes. */
  filled:
    "bg-[light-dark(var(--ink),var(--ground))] text-[light-dark(var(--ground),var(--ink))] hover:ring-2 hover:ring-current forced-colors:border-2",
};

type IconButtonProps = Omit<ComponentProps<"button">, "className" | "children"> & {
  label: string;
  icon: LucideIcon;
  look?: keyof typeof LOOKS;
};

export function IconButton({ label, icon: Icon, look = "plain", ...button }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`grid size-11 shrink-0 place-items-center rounded-full ${LOOKS[look]}`}
      {...button}
    >
      <Icon className="size-5.5" aria-hidden="true" />
    </button>
  );
}
