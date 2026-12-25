import { encode } from "uqr";

/** Drawn right here, as what it contains can be a secret. Always dark on light, or some cameras cannot read it. */
export function QrCode({ text, label }: { text: string; label: string }) {
  // Four empty squares around it are part of the standard.
  const { size, data } = encode(text, { ecc: "M", border: 4 });
  const squares = data.flatMap((row, y) => row.map((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : "")));
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className="mx-auto w-full max-w-60 rounded-control bg-plate text-rim"
    >
      <path d={squares.join("")} fill="currentColor" />
    </svg>
  );
}
