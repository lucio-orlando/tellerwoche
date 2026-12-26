const OUT_OF_VIEW_MS = 1500;
/** The most that the time between two frames counts for, as nobody knows what a camera that hangs would see. */
const LONGEST_FRAME_MS = 500;

const READS = 2;
/** For codes that could be misread, as blurred ones are. */
const READS_IN_DOUBT = 3;

/**
 * Decides which codes that the camera reads are new packages. Call the gate for every frame, with all codes
 * in it or none, and with the time of `performance.now()`. It returns the codes that count, which needs two
 * reads in a row, or three if the code is also among the `doubtful` ones. It follows each code on its own.
 *
 * A code counts again only after frames without it were seen for 1.5 seconds.
 */
export function createScanGate(): (codes: readonly string[], nowMs: number, doubtful?: readonly string[]) => string[] {
  /** The codes that have counted and may still be in view, with the time for which frames lack them. */
  const inView = new Map<string, number>();
  /** The codes of the last frame, with the number of frames in a row that had them. */
  let previous: ReadonlyMap<string, number> = new Map();
  let previousMs = 0;

  return (codes, nowMs, doubtful = []) => {
    const read = new Map(codes.map((code) => [code, (previous.get(code) ?? 0) + 1]));
    const passed = Math.min(nowMs - previousMs, LONGEST_FRAME_MS);
    for (const [code, missingMs] of inView) {
      // The first frame without a code only begins the time.
      const missing = read.has(code) || previous.has(code) ? 0 : missingMs + passed;
      if (missing >= OUT_OF_VIEW_MS) inView.delete(code);
      else inView.set(code, missing);
    }

    const isEnough = (code: string, reads: number) => reads >= (doubtful.includes(code) ? READS_IN_DOUBT : READS);
    const counting = [...read].filter(([code, reads]) => isEnough(code, reads) && !inView.has(code)).map(([code]) => code);
    for (const code of counting) inView.set(code, 0);
    previous = read;
    previousMs = nowMs;
    return counting;
  };
}
