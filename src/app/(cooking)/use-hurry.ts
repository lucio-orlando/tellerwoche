import { useLayoutEffect, useRef } from "react";

/** Somebody who taps twice in a hurry has seen nothing new in this time. */
const HURRY_MS = 500;

/**
 * For a button that takes the place of another one. Tells whether a press was still meant for that one, because it
 * comes too soon after `what` stands there has changed, or after such a press.
 */
export function useHurry(what: string): (press: { timeStamp: number }) => boolean {
  const shown = useRef(what);
  const calmFrom = useRef(0);
  useLayoutEffect(() => {
    if (shown.current === what) return;
    shown.current = what;
    calmFrom.current = performance.now() + HURRY_MS;
  }, [what]);
  return ({ timeStamp }) => {
    if (timeStamp >= calmFrom.current) return false;
    calmFrom.current = Math.max(calmFrom.current, timeStamp + HURRY_MS);
    return true;
  };
}
