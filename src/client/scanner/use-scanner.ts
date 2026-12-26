import { useEffect, useEffectEvent, useRef, useState } from "react";
import { parseBarcode } from "@/domain/barcode";
import { type Problem, ScannerError } from "./problem";
import { type Progress, scan } from "./scan";
import { createScanGate } from "./scan-gate";

/** What the camera does. It is off until somebody starts it. */
export type ScannerState = { name: "off" } | Progress | { name: "problem"; problem: Problem };

/** Runs the camera in a video while the component is there. `onCount` gets every code that counts as a new package. */
export function useScanner(onCount: (code: string) => void) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<ScannerState>({ name: "off" });
  const [starts, setStarts] = useState(0);
  // One for all starts, as a package that stays in view must not count again.
  const [gate] = useState(createScanGate);
  const count = useEffectEvent(onCount);

  useEffect(() => {
    if (starts === 0) return;
    const leaving = new AbortController();
    scan(video.current!, {
      signal: leaving.signal,
      onProgress: setState,
      onRead: (texts) => gate(texts.flatMap(codeOf), performance.now()).forEach((code) => count(code)),
    }).catch((error: unknown) => {
      if (leaving.signal.aborted) return;
      if (!(error instanceof ScannerError)) console.error("Scanning failed:", error);
      setState({ name: "problem", problem: error instanceof ScannerError ? error.problem : "notLoaded" });
    });
    return () => leaving.abort();
  }, [starts, gate]);

  return { video, state, start: () => setStarts(starts + 1) };
}

/** One code per product, whatever the camera makes of it. Labels of the shop keep their digits, and misreads go. */
function codeOf(text: string): string[] {
  const barcode = parseBarcode(text);
  if (!barcode) return [];
  return [barcode.kind === "product" ? barcode.code : text];
}
