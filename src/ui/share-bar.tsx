type Part = {
  name: string;
  /** Such as "1.5". */
  amount: string;
  /** How large it is, compared with the others. One of 0 is left out. */
  share: number;
  /** What nobody gets. It is grey. */
  isRest?: boolean;
};

/**
 * Steps of the colour of the day, which begin again after the last one, so that neighbours always differ. A page that has
 * this colour itself gives other ones, see `day-page` in globals.css. The lighter ones have dark letters in both modes.
 */
const STEPS = [
  "bg-(--share-1,var(--day)) text-(--on-share-1,var(--on-day))",
  "bg-(--share-2,color-mix(in_srgb,var(--bright)_65%,#fff)) text-[#17151a]",
  "bg-(--share-3,color-mix(in_srgb,var(--bright)_40%,#fff)) text-[#17151a]",
];

/** Of all parts together. No screen is that wide. */
const WIDTH = 10_000;

/**
 * How a dish is divided: a row of parts, each as wide as its share. A name that does not fit into its part is left out
 * rather than cut off, so it has to stand elsewhere on the page as well.
 */
export function ShareBar({ parts }: { parts: Part[] }) {
  const shown = parts.filter(({ share }) => share > 0);
  if (shown.length === 0) return null;
  const whole = shown.reduce((sum, { share }) => sum + share, 0);
  return (
    <ul className="flex h-15.5 gap-[3px] overflow-hidden rounded-field leading-[1.3] contain-inline-size">
      {shown.map(({ name, amount, share, isRest }, i) => (
        <li
          key={i}
          className={`min-w-0 overflow-hidden forced-colors:border forced-colors:first:rounded-l-field forced-colors:last:rounded-r-field ${isRest ? "bg-quiet text-ink" : STEPS[i % STEPS.length]}`}
        >
          {/* Its width without a style attribute: a row that is too narrow makes its parts smaller in proportion to this. */}
          <svg width={(share / whole) * WIDTH} height="0" aria-hidden="true" />
          <div className="@container flex h-full flex-col justify-center">
            <WholeLine className="font-bold">{name}</WholeLine>
            <WholeLine className="font-medium tabular-nums">{amount}</WholeLine>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Seen whole or not at all: what is too wide for its line wraps into a second one, and that is out of sight. In a small
 * part, the letters are smaller, so that this seldom happens.
 */
function WholeLine({ className, children }: { className: string; children: string }) {
  return (
    <span className={`flex h-[1lh] flex-wrap overflow-hidden px-[min(0.75rem,6cqi)] text-[clamp(0.875rem,28cqi,1.0625rem)] before:h-full ${className}`}>
      <span className="min-w-0 overflow-hidden whitespace-nowrap">{children}</span>
    </span>
  );
}
