import { type TouchEvent, useEffect, useEffectEvent, useRef } from "react";

/** A shorter one is a tap with a shaky hand. */
const SWIPE_PX = 60;
/** From here, phones go back a page. */
const EDGE_PX = 24;

/** In a field, arrows and fingers move the cursor. */
const isField = (target: EventTarget | null) => target instanceof HTMLElement && target.matches("input:not([type=checkbox])");

/**
 * Turns to the next or the previous step like a page: with the arrow keys, wherever the focus is, and by
 * swiping over what gets the returned handlers.
 */
export function useTurning(turn: (direction: 1 | -1) => void, isOff: boolean) {
  const press = useEffectEvent((event: KeyboardEvent) => {
    const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : null;
    const isOther = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented;
    // Somebody who holds the key would run through the whole recipe.
    if (!direction || event.repeat || isOff || isOther || isField(event.target)) return;
    event.preventDefault();
    turn(direction);
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => press(event);
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, []);

  const start = useRef<{ x: number; y: number }>(null);
  return {
    onTouchStart: ({ touches, target }: TouchEvent) => {
      const finger = touches[0];
      const isZoomed = (window.visualViewport?.scale ?? 1) > 1.01;
      const isAtEdge = !finger || finger.clientX < EDGE_PX || finger.clientX > innerWidth - EDGE_PX;
      start.current = touches.length > 1 || isZoomed || isAtEdge || isField(target) ? null : { x: finger.clientX, y: finger.clientY };
    },
    onTouchEnd: ({ changedTouches }: TouchEvent) => {
      const finger = changedTouches[0];
      if (!start.current || !finger || isOff) return;
      const [right, down] = [finger.clientX - start.current.x, finger.clientY - start.current.y];
      start.current = null;
      // Mostly sideways, or else somebody scrolls.
      if (Math.abs(right) > SWIPE_PX && Math.abs(right) > 2 * Math.abs(down)) turn(right < 0 ? 1 : -1);
    },
  };
}
