const OUT_OF_VIEW_MS = 1500;

/**
 * Decides when a code that the camera reads is a new package. Call the gate for every frame, with null if
 * nothing was read; it returns the code if it counts, which needs two reads in a row.
 *
 * A code counts again only after frames without it were seen for 1.5 seconds. A pause between two frames
 * proves nothing, so a slow phone does not count a package twice.
 */
export function createScanGate(): (code: string | null, nowMs: number) => string | null {
  /** The codes that have counted and may still be in view, and since when they are missing. */
  const inView = new Map<string, number | null>();
  let previous: string | null = null;

  return (code, nowMs) => {
    for (const [known, missingSince] of inView) {
      if (known === code) inView.set(known, null);
      else if (missingSince === null) inView.set(known, nowMs);
      else if (nowMs - missingSince >= OUT_OF_VIEW_MS) inView.delete(known);
    }

    const counts = code !== null && code === previous && !inView.has(code);
    previous = code;
    if (!counts) return null;
    inView.set(code, null);
    return code;
  };
}
