import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { parseBarcode } from "@/domain/barcode";
import { isCameraAllowed } from "./camera";
import { type Problem, ScannerError } from "./problem";
import type { Reading } from "./reader";
import { type Progress, scan } from "./scan";
import { createScanGate } from "./scan-gate";

/** What the camera does. It is off until somebody starts it, or opens the page with a tap and has allowed it before. */
export type ScannerState = { name: "off" } | Progress | { name: "problem"; problem: Problem };

/** Whether the way back of the browser has led to this page, and no tap since. The tap that led away from it can still count for the browser. */
let hasGoneBack = false;
if (typeof window !== "undefined") {
  addEventListener("popstate", () => void (hasGoneBack = true));
  addEventListener("click", () => void (hasGoneBack = false), { capture: true });
}

/** Runs the camera in a video while the component is there. `onCount` gets every code that counts as a new package. */
export function useScanner(onCount: (code: string) => void) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<ScannerState>({ name: "off" });
  const [starts, setStarts] = useState(0);
  // One for all starts, as a package that stays in view must not count again.
  const [gate] = useState(createScanGate);
  const count = useEffectEvent(onCount);

  // True if the server has sent this page, after a reload or for an address. Then no tap in the app has led here.
  const [isFromServer] = useState(useSyncExternalStore(() => () => {}, () => false, () => true));

  useEffect(() => {
    // Nobody expects a camera after waiting for long, or after going back. This runs before the browser tells of the latter.
    if (isFromServer || !navigator.userActivation?.isActive) return;
    let isHere = true;
    void isCameraAllowed().then((isAllowed) => {
      if (isAllowed && isHere && !hasGoneBack) setStarts((before) => before || 1);
    });
    return () => void (isHere = false);
  }, [isFromServer]);

  useEffect(() => {
    if (starts === 0) return;
    const leaving = new AbortController();
    const countSafely = (code: string) => {
      try {
        count(code);
      } catch (error) {
        // A fault of the page is no fault of the camera, and the next package may be fine.
        reportError(error);
      }
    };
    scan(video.current!, {
      signal: leaving.signal,
      onProgress: setState,
      onRead: (read) => {
        const readings = read.flatMap(withOneCode);
        const doubtful = readings.filter(({ isDoubtful }) => isDoubtful);
        gate(readings.map(textOf), performance.now(), doubtful.map(textOf)).forEach(countSafely);
      },
    }).catch((error: unknown) => {
      if (leaving.signal.aborted) return;
      if (!(error instanceof ScannerError)) console.error("Scanning failed:", error);
      setState({ name: "problem", problem: error instanceof ScannerError ? error.problem : "broken" });
    });
    return () => leaving.abort();
  }, [starts, gate]);

  return { video, state, start: () => setStarts((before) => before + 1) };
}

const textOf = ({ text }: Reading) => text;

/** One code per product, whatever the camera makes of it. Labels of the shop keep their digits, and misreads go. */
function withOneCode({ text, isDoubtful }: Reading): Reading[] {
  const barcode = parseBarcode(text);
  if (!barcode) return [];
  return [{ text: barcode.kind === "product" ? barcode.code : text, isDoubtful }];
}
