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
      className="grid size-11 place-items-center text-enamel -outline-offset-4 select-none hover:bg-enamel-soft active:bg-enamel-soft aria-disabled:pointer-events-none aria-disabled:text-outline aria-disabled:opacity-50"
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
    <div className="flex shrink-0 items-center overflow-hidden rounded-control border-2 border-outline">
      <StepButton label={less} icon={Minus} onStep={onLess} />
      {value === undefined ? (
        <span className="h-6 w-0.5 bg-ground" />
      ) : (
        <span aria-live={isQuiet ? undefined : "polite"} className="min-w-9 text-center font-semibold tabular-nums">
          {value}
        </span>
      )}
      <StepButton label={more} icon={Plus} onStep={onMore} />
    </div>
  );
}
