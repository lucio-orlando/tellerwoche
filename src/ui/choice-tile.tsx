import { type ReactNode, useId } from "react";

type ChoiceTileProps = {
  name: string;
  isChecked: boolean;
  isDisabled?: boolean;
  /** With the thick upper edge that a planned day has in the week as well. */
  isPlanned?: boolean;
  onChoose: () => void;
  children: ReactNode;
};

/** One of a few short answers beside each other. A radio button that looks like a tile. */
export function ChoiceTile({ name, isChecked, isDisabled, isPlanned, onChoose, children }: ChoiceTileProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={`relative grid min-h-11 cursor-pointer place-content-center justify-items-center rounded-control border-2 border-outline bg-surface px-0.5 py-1 outline-enamel has-checked:border-enamel has-checked:bg-enamel-soft has-focus-visible:outline-3 has-focus-visible:outline-offset-1 has-disabled:cursor-default has-disabled:border-dashed has-disabled:text-muted ${isPlanned ? "border-t-[7px]" : ""}`}
    >
      <input id={id} type="radio" name={name} checked={isChecked} disabled={isDisabled} onChange={onChoose} className="sr-only" />
      {children}
    </label>
  );
}
