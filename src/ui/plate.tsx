const DAYS = [0, 1, 2, 3, 4, 5, 6];

/**
 * A plate from above, whose rim has one segment per day, Monday first and clockwise from the top.
 * `day` is the one to highlight. The same drawing is in src/app/icon.svg.
 */
export function Plate({ day, className }: { day?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" className={className} aria-hidden="true">
      {DAYS.map((index) => (
        <circle
          key={index}
          cx="16"
          cy="16"
          r="14.25"
          strokeWidth="3"
          // One of seven parts of the circumference: a segment between two half gaps.
          strokeDasharray="10.59 78.945"
          strokeDashoffset="-1.1"
          transform={`rotate(${(index * 360) / 7 - 90} 16 16)`}
          className={index === day ? "stroke-yolk" : undefined}
        />
      ))}
      <circle cx="16" cy="16" r="9.75" strokeWidth="1" />
    </svg>
  );
}
