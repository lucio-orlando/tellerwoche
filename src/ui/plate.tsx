const DAYS = [0, 1, 2, 3, 4, 5, 6];

type PlateProps = {
  /** The one to highlight. */
  day?: number;
  /** Which days have something on them. The others are only a thin line, so that it can be seen without colours. */
  filled?: boolean[];
  /** The logo: every segment in the bright colour of its day, around a white plate. Otherwise all have that of the text. */
  isColourful?: boolean;
  className?: string;
};

/**
 * A plate from above, whose rim has one segment per day, Monday first and clockwise from the top. The icons of the
 * app show it too, see scripts/icons/plate.svg and src/app/icon.svg.
 */
export function Plate({ day, filled, isColourful, className }: PlateProps) {
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" className={className} aria-hidden="true">
      {isColourful && <circle cx="16" cy="16" r="11.1" stroke="none" className="fill-plate" />}
      {DAYS.map((index) => (
        <circle
          key={index}
          data-day={isColourful ? index : undefined}
          cx="16"
          cy="16"
          r="13.25"
          strokeWidth={filled && !filled[index] ? 1 : 4.5}
          // One of seven parts of the circumference: a segment between two half gaps.
          strokeDasharray="10.39 72.862"
          strokeDashoffset="-0.75"
          transform={`rotate(${(index * 360) / 7 - 90} 16 16)`}
          className={isColourful ? "stroke-(--bright)" : index === day ? "stroke-ink" : undefined}
        />
      ))}
    </svg>
  );
}
