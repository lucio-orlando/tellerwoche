import { Minus, Plus, type LucideIcon } from "lucide-react";

type StepButtonProps = { label: string; icon: LucideIcon; onStep?: () => void };

/** Without `onStep` it goes no further, but keeps the focus, so that a keyboard does not lose its place. */
function StepButton({ label, icon: Icon, onStep }: StepButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={onStep ? undefined : true}
      onClick={onStep}
      className="grid size-11 shrink-0 place-items-center rounded-full bg-quiet text-ink select-none hover:bg-line active:bg-line aria-disabled:pointer-events-none aria-disabled:opacity-40 forced-colors:border-2"
    >
      <Icon className="size-5" aria-hidden="true" />
    </button>
  );
}

export type Steps = {
  less: string;
  more: string;
  /** Undefined where it goes no further. */
  onLess?: () => void;
  onMore?: () => void;
};

type StepperProps = Steps & {
  /** Stands between the two, unless it is written elsewhere. */
  value?: string;
  /** The page tells screen readers about the new value itself. */
  isQuiet?: boolean;
};

/** Less and more. */
export function Stepper({ less, more, onLess, onMore, value, isQuiet }: StepperProps) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <StepButton label={less} icon={Minus} onStep={onLess} />
      {value !== undefined && (
        <span aria-live={isQuiet ? undefined : "polite"} className="min-w-8 text-center text-row font-semibold tabular-nums">
          {value}
        </span>
      )}
      <StepButton label={more} icon={Plus} onStep={onMore} />
    </div>
  );
}
