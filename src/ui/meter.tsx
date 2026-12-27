/** How much of something is there, in the current colour. The numbers stand beside it. 1 is all of it, and more is still a full line. */
export function Meter({ share }: { share: number }) {
  // Of a goal of 0, nothing is no share at all, and anything is more than all of it.
  const full = share > 0 ? Math.min(share, 1) : 0;
  const bar = { height: "100%", rx: 2.5, fill: "currentColor" };
  return (
    <svg className="block h-[5px] w-full" aria-hidden="true">
      <rect {...bar} width="100%" opacity={0.22} />
      <rect {...bar} width={`${full * 100}%`} />
    </svg>
  );
}
