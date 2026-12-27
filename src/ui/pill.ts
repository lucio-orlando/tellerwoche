/**
 * One of a few answers, of which the chosen one is filled: a button says so with `aria-pressed`, a link with
 * `aria-current`. Its height, padding and size of letters are up to where it stands. Forced colours need their own for
 * the chosen one, and an edge around each. Joined into one surface, answers are `Segments`.
 */
export const choicePillClass =
  "rounded-full bg-quiet font-semibold text-ink hover:bg-line forced-colors:border-2 " +
  "aria-pressed:bg-ink aria-pressed:text-ground forced-colors:aria-pressed:bg-[Highlight] forced-colors:aria-pressed:text-[HighlightText] forced-colors:aria-pressed:forced-color-adjust-none " +
  "aria-[current]:bg-ink aria-[current]:text-ground forced-colors:aria-[current]:bg-[Highlight] forced-colors:aria-[current]:text-[HighlightText] forced-colors:aria-[current]:forced-color-adjust-none";

/** A small main button inside a row or a field, where a `Button` would be too high. Its padding is up to where it stands. */
export const filledPillClass = "min-h-11 rounded-full bg-ink font-bold text-ground hover:bg-ink/85 forced-colors:border-2";
