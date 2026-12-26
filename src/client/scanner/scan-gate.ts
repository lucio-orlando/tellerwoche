const OUT_OF_VIEW_MS = 1500;
/** The most that the time between two frames counts for, as nobody knows what a camera that hangs would see. */
const LONGEST_FRAME_MS = 500;

/**
 * Decides which codes that the camera reads are new packages. Call the gate for every frame, with all codes
 * in it or none, and with the time of `performance.now()`. It returns the codes that count, which needs two
 * reads in a row, and follows each code on its own.
 *
 * A code counts again only after frames without it were seen for 1.5 seconds.
 */
export function createScanGate(): (codes: readonly string[], nowMs: number) => string[] {
  /** The codes that have counted and may still be in view, with the time for which frames lack them. */
  const inView = new Map<string, number>();
  let previous: ReadonlySet<string> = new Set();
  let previousMs = 0;

  return (codes, nowMs) => {
    const read = new Set(codes);
    const passed = Math.min(nowMs - previousMs, LONGEST_FRAME_MS);
    for (const [code, missingMs] of inView) {
      // The first frame without a code only begins the time.
      const missing = read.has(code) || previous.has(code) ? 0 : missingMs + passed;
      if (missing >= OUT_OF_VIEW_MS) inView.delete(code);
      else inView.set(code, missing);
    }

    const counting = [...read].filter((code) => previous.has(code) && !inView.has(code));
    for (const code of counting) inView.set(code, 0);
    previous = read;
    previousMs = nowMs;
    return counting;
  };
}
