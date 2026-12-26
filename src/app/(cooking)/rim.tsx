const RADIUS = 14.25;
const LENGTH = 2 * Math.PI * RADIUS;
const GAP = 2.2;

type RimProps = {
  /** How large the parts are, relative to each other. */
  parts: number[];
  isFilled: (index: number) => boolean;
  className?: string;
};

/**
 * The plate of the app with other parts than days: the steps of a recipe, or the portions of a dish, clockwise
 * from the top. As on the week, what is not filled is only a thin line, so that it can be seen without colours.
 */
export function Rim({ parts, isFilled, className }: RimProps) {
  const total = parts.reduce((sum, part) => sum + part, 0) || 1;
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((sum, part) => sum + part, 0));
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" className={className} aria-hidden="true">
      {parts.map((part, i) => {
        const length = (part / total) * LENGTH;
        // Many small parts would be nothing but gaps. A single one needs none.
        const gap = parts.length > 1 ? Math.min(GAP, length / 3) : 0;
        return (
          <circle
            key={i}
            cx="16"
            cy="16"
            r={RADIUS}
            strokeWidth={isFilled(i) ? 3 : 1}
            strokeDasharray={`${(length - gap).toFixed(3)} ${(LENGTH - length + gap).toFixed(3)}`}
            strokeDashoffset={(-(starts[i]! / total) * LENGTH - gap / 2).toFixed(3)}
            transform="rotate(-90 16 16)"
          />
        );
      })}
      <circle cx="16" cy="16" r="9.75" strokeWidth="1" />
    </svg>
  );
}
