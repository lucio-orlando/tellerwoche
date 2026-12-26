import { useCallback, useEffect, useRef } from "react";

/** For so long after the last touch, everything stays where it is. */
const CALM_MS = 3000;

/**
 * For what moves something on the screen without being asked, so that nothing slides under a finger: calls `then`
 * as soon as nobody touches, scrolls or types any more, which can be at once. A finger that rests still touches.
 * Returns how to give up on it.
 */
export function useCalm(): (then: () => void) => () => void {
  const touches = useTouches();
  return useCallback(
    (then) => {
      let timer: ReturnType<typeof setTimeout>;
      const wait = () => {
        const left = (touches.current.isHeld ? Date.now() : touches.current.at) + CALM_MS - Date.now();
        if (left > 0) timer = setTimeout(wait, left);
        else then();
      };
      wait();
      return () => clearTimeout(timer);
    },
    [touches],
  );
}

/** `pointercancel` is not among them: the finger that scrolls is still there. The last two end a press without `pointerup`. */
const RELEASES = ["pointerup", "touchend", "touchcancel", "contextmenu", "dragend"];

/** When somebody last touched, scrolled or typed, and whether a finger or a button is still down. */
function useTouches() {
  const touches = useRef({ at: 0, isHeld: false });
  useEffect(() => {
    const touch = ({ type }: Event) => {
      const isHeld = type === "pointerdown" || (touches.current.isHeld && !RELEASES.includes(type));
      touches.current = { at: Date.now(), isHeld };
    };
    const kinds = ["pointerdown", "keydown", "scroll", "wheel", ...RELEASES];
    for (const kind of kinds) addEventListener(kind, touch, { capture: true, passive: true });
    return () => {
      for (const kind of kinds) removeEventListener(kind, touch, { capture: true });
    };
  }, []);
  return touches;
}
