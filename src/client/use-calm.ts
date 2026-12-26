import { useCallback, useEffect, useRef } from "react";

/** For so long after the last touch, everything stays where it is. */
const CALM_MS = 3000;

/**
 * For what moves something on the screen without being asked, so that nothing slides under a finger: calls `then`
 * as soon as nobody touches, scrolls or types any more, which can be at once. Returns how to give up on it.
 */
export function useCalm(): (then: () => void) => () => void {
  const touchedAt = useTouches();
  return useCallback(
    (then) => {
      let timer: ReturnType<typeof setTimeout>;
      const wait = () => {
        const left = touchedAt.current + CALM_MS - Date.now();
        if (left > 0) timer = setTimeout(wait, left);
        else then();
      };
      wait();
      return () => clearTimeout(timer);
    },
    [touchedAt],
  );
}

/** When somebody last touched, scrolled or typed. */
function useTouches() {
  const touchedAt = useRef(0);
  useEffect(() => {
    const touch = () => {
      touchedAt.current = Date.now();
    };
    const kinds = ["pointerdown", "keydown", "scroll", "wheel"];
    for (const kind of kinds) addEventListener(kind, touch, { capture: true, passive: true });
    return () => {
      for (const kind of kinds) removeEventListener(kind, touch, { capture: true });
    };
  }, []);
  return touchedAt;
}
