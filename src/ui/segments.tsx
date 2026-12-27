import type { LucideIcon } from "lucide-react";

type SegmentsProps<T extends string> = {
  /** What the choice is about, for screen readers. */
  label: string;
  options: { value: T; label: string; icon?: LucideIcon }[];
  /** Null as long as nothing is chosen. */
  value: T | null;
  onChange: (value: T) => void;
  /** What was chosen is on its way, and until then nothing else can be. No button loses the focus over it. */
  isPending?: boolean;
  /** Beside a name in a row. */
  size?: "small";
};

/**
 * A few short answers in one control, of which one counts at once. In a narrow container, the words get the room of
 * the icons, and what still does not fit goes into a second row. Forced colours need their own for the chosen one.
 */
export function Segments<T extends string>({ label, options, value, onChange, isPending, size }: SegmentsProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap rounded-[1.5rem] bg-quiet forced-colors:border-2">
      {options.map(({ value: one, label: name, icon: Icon }) => (
        <button
          key={one}
          type="button"
          aria-pressed={one === value}
          aria-disabled={isPending || undefined}
          onClick={() => !isPending && onChange(one)}
          className={`flex grow items-center justify-center gap-1.5 rounded-[1.5rem] px-2.5 font-semibold text-muted hover:text-ink aria-pressed:bg-ink aria-pressed:text-ground aria-disabled:opacity-60 forced-colors:aria-pressed:bg-[Highlight] forced-colors:aria-pressed:text-[HighlightText] forced-colors:aria-pressed:forced-color-adjust-none ${size === "small" ? "min-h-11 text-sm" : "min-h-12"}`}
        >
          {Icon && <Icon className="size-5 shrink-0 @max-[20rem]:hidden" aria-hidden="true" />}
          {name}
        </button>
      ))}
    </div>
  );
}
