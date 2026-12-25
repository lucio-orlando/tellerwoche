import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";

type IconButtonProps = Omit<ComponentProps<"button">, "className" | "children"> & { label: string; icon: LucideIcon };

export function IconButton({ label, icon: Icon, ...button }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      className="grid size-11 shrink-0 place-items-center rounded-control text-muted hover:text-ink"
      {...button}
    >
      <Icon className="size-5" aria-hidden="true" />
    </button>
  );
}
