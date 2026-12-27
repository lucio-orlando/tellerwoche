import { type ReactNode, useId } from "react";
import { dayProps } from "./day";

type ChoiceTileProps = {
  name: string;
  isChecked: boolean;
  isDisabled?: boolean;
  /** For a choice of days: the tile stands for this one, and has its colours while it is filled. */
  day?: { date: string; today: string };
  /** The chosen one is, unless a whole range of days is meant. */
  isFilled?: boolean;
  onChoose: () => void;
  children: ReactNode;
};

/** Forced colours need their own for the chosen one, and an edge around each. */
const TILE =
  "relative grid cursor-pointer place-content-center justify-items-center has-focus-visible:z-1 has-focus-visible:outline-3 has-disabled:cursor-default forced-colors:border-2 forced-colors:has-disabled:border-dashed forced-colors:has-checked:bg-[Highlight] forced-colors:has-checked:text-[HighlightText] forced-colors:has-checked:forced-color-adjust-none";

/**
 * A pill. On an area of a day, it swaps the two colours of that day. Nothing there is see-through, so one that cannot be
 * chosen has a dashed edge. `hover:` is stronger than `in-data-day:`, so what a pointer changes elsewhere has to leave
 * the day out.
 */
const PILL =
  "min-h-11 rounded-full bg-quiet px-1.5 py-1 text-ink outline-ink has-focus-visible:outline-offset-2 not-in-data-day:hover:bg-line has-checked:bg-ink has-checked:text-ground not-in-data-day:has-disabled:opacity-60 " +
  "in-data-day:border-2 in-data-day:border-on-day/75 in-data-day:bg-day in-data-day:text-on-day in-data-day:outline-on-day in-data-day:hover:border-on-day in-data-day:has-disabled:border-dashed in-data-day:has-checked:border-on-day in-data-day:has-checked:bg-on-day in-data-day:has-checked:text-day";

/** The ring of the chosen day and that of the focus lie around each other. A finger may also hit half of the gap beside it. */
const DAY =
  "min-h-17 rounded-day px-0.5 py-1.5 outline-ink before:absolute before:-inset-[0.1875rem] has-focus-visible:outline-offset-1 " +
  "has-checked:z-1 has-checked:ring-3 has-checked:ring-ink has-checked:ring-offset-3 has-checked:ring-offset-ground has-checked:has-focus-visible:outline-offset-6";

/** One of a few short answers beside each other. A radio button that looks like a tile. */
export function ChoiceTile({ name, isChecked, isDisabled, day, isFilled = isChecked, onChoose, children }: ChoiceTileProps) {
  const id = useId();
  const surface = isFilled ? "bg-day text-on-day" : "bg-quiet text-ink hover:bg-line has-disabled:bg-ground has-disabled:text-muted";
  return (
    <label
      htmlFor={id}
      {...(day && isFilled && dayProps(day.date, day.today))}
      className={`${TILE} ${day ? `${DAY} ${surface}` : PILL}`}
    >
      <input id={id} type="radio" name={name} checked={isChecked} disabled={isDisabled} onChange={onChoose} className="sr-only" />
      {children}
    </label>
  );
}
