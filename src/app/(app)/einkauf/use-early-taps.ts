import { type MouseEvent, type PointerEvent, useLayoutEffect, useRef } from "react";

type Place = { id: string; line: DOMRect; tick: DOMRect };
export type EarlyTap = { id: string; isOnTick: boolean };

/**
 * While the lines move, a tap would hit another one than the person has aimed at a moment before. It counts
 * for the line that stood there until then. Give the props to what holds the lines, which must not react to
 * pointers themselves meanwhile, so that taps on them land on it. What lies above the lines gets its own.
 */
export function useEarlyTaps(isMoving: boolean, onTap: (tap: EarlyTap) => void) {
  const places = useRef<Place[]>([]);
  const early = useRef<EarlyTap | null>(null);
  // Before the first picture of the movement.
  useLayoutEffect(() => {
    places.current = isMoving ? placesNow() : [];
  }, [isMoving]);
  return {
    onPointerDownCapture({ clientX, clientY, target, currentTarget }: PointerEvent) {
      const isAt = ({ left, right, top, bottom }: DOMRect) => clientX >= left && clientX < right && clientY >= top && clientY < bottom;
      const hit = target === currentTarget && places.current.find(({ line }) => isAt(line));
      early.current = hit ? { id: hit.id, isOnTick: isAt(hit.tick) } : null;
    },
    onPointerCancel() {
      early.current = null;
    },
    // Only now, as a touch can also become scrolling. The lines have often arrived by then.
    onClickCapture(event: MouseEvent) {
      const tap = early.current;
      if (!tap) return;
      early.current = null;
      event.stopPropagation();
      onTap(tap);
    },
  };
}

const placesNow = (): Place[] =>
  [...document.querySelectorAll<HTMLElement>("[data-line]")].map((line) => ({
    id: line.dataset.line!,
    line: line.getBoundingClientRect(),
    tick: line.querySelector("[role=checkbox]")!.getBoundingClientRect(),
  }));
