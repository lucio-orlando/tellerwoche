import type { Place } from "./place";

/** With more of them, the parts would be too small to be told apart. */
const MAX_PARTS = 12;

/** Thinner, as in some colours it could hardly be told from what is behind. */
const EMPTY = "h-1.25 bg-ink/20 forced-colors:border";
/** Forced colours take surfaces away, and an edge would not tell what is behind and what is not. */
const FULL = "h-2.5 bg-(--main,var(--ink)) forced-colors:bg-[CanvasText] forced-colors:forced-color-adjust-none";

/**
 * How far somebody is, to be seen from the other side of the kitchen: one part for every step, or a single bar that fills.
 * The number of the step stands below it.
 */
export function ProgressBar({ steps, place }: { steps: number; place: Place }) {
  const step = place === "end" ? steps : place;
  if (steps > MAX_PARTS) {
    return (
      <div data-progress className="text-(--main,var(--ink))" aria-hidden="true">
        <svg className="block h-2.5 w-full rounded-full forced-colors:border">
          <rect y="25%" width="100%" height="50%" rx="2.5" className="fill-ink/20" />
          <rect width={`${(step / steps) * 100}%`} height="100%" rx="5" fill="currentColor" />
        </svg>
      </div>
    );
  }
  const lookOf = (number: number) => {
    if (number > step) return EMPTY;
    return place === "end" || number === step ? FULL : `${FULL} opacity-60`;
  };
  return (
    <div data-progress className="flex h-2.5 items-center gap-[min(0.3125rem,3%)]" aria-hidden="true">
      {Array.from({ length: steps }, (_, i) => (
        <span key={i} className={`min-w-0 grow basis-0 rounded-full ${lookOf(i + 1)}`} />
      ))}
    </div>
  );
}
