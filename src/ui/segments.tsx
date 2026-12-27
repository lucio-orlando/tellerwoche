import type { LucideIcon } from "lucide-react";

type SegmentsProps<T extends string> = {
  /** What the choice is about, for screen readers. */
  label: string;
  options: { value: T; label: string; icon?: LucideIcon }[];
  /** Null as long as nothing is chosen. */
  value: T | null;
  /** Also called for the answer that counts already. */
  onChange: (value: T) => void;
  /** What was chosen is on its way, and until then nothing else can be. No button loses the focus over it. */
  isPending?: boolean;
  /** Beside a name in a row. On a small phone, it leaves the name more room. */
  size?: "small";
  /** The answer may be another one by now. Then it is not filled, and has a dashed edge. */
  isDoubtful?: boolean;
};

const SIZES = {
  small: "min-h-11 min-w-[max(2.75rem,min(4rem,17vw))] px-[min(0.625rem,2.5vw)] text-sm",
  normal: "min-h-12 px-2.5",
};

const IN_DOUBT =
  "data-doubtful:aria-pressed:relative data-doubtful:aria-pressed:bg-ground data-doubtful:aria-pressed:text-ink data-doubtful:aria-pressed:before:absolute " +
  "data-doubtful:aria-pressed:before:inset-0 data-doubtful:aria-pressed:before:rounded-[inherit] data-doubtful:aria-pressed:before:border-2 data-doubtful:aria-pressed:before:border-dashed";

/**
 * A few short answers in one control, of which one counts at once. In a narrow container, the words get the room of
 * the icons, and what still does not fit goes into a second row. Forced colours need their own for the chosen one.
 */
export function Segments<T extends string>({ label, options, value, onChange, isPending, size, isDoubtful }: SegmentsProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap rounded-[1.5rem] bg-quiet forced-colors:border-2">
      {options.map(({ value: one, label: name, icon: Icon }) => (
        <button
          key={one}
          type="button"
          aria-pressed={one === value}
          data-doubtful={isDoubtful || undefined}
          aria-disabled={isPending || undefined}
          onClick={() => !isPending && onChange(one)}
          className={`flex grow items-center justify-center gap-1.5 rounded-[1.5rem] font-semibold text-muted hover:text-ink aria-pressed:bg-ink aria-pressed:text-ground aria-disabled:opacity-60 ${IN_DOUBT} forced-colors:not-data-doubtful:aria-pressed:bg-[Highlight] forced-colors:not-data-doubtful:aria-pressed:text-[HighlightText] forced-colors:not-data-doubtful:aria-pressed:forced-color-adjust-none ${SIZES[size ?? "normal"]}`}
        >
          {Icon && <Icon className="size-5 shrink-0 @max-[20rem]:hidden" aria-hidden="true" />}
          {name}
        </button>
      ))}
    </div>
  );
}
