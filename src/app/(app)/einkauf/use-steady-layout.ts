import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Layout, layoutOf, type Row, withNewcomers } from "./rows";

export type PlacedRow = { row: Row; asPlaced: Row; isGone: boolean };

/** For so long after the last touch, every line stays where it is. */
const CALM_MS = 3000;
/** As long as the transition of a line that leaves. */
export const MOVE_MS = 200;

/**
 * Where the lines stand on the screen. What is ticked, comes or goes changes this only while nobody touches the
 * list, so that no other line slides under a finger. Until then, a tick shows where it was made, and can be
 * taken back there. A line that somebody else has removed keeps its place as well, and each keeps its height.
 */
export function useSteadyLayout(rows: Row[]) {
  const next = useMemo(() => layoutOf(rows), [rows]);
  const [held, setHeld] = useState({ layout: next, rows });
  const [isMoving, setIsMoving] = useState(false);
  const touchedAt = useTouches();
  const latest = useRef({ layout: next, rows });
  useEffect(() => {
    latest.current = { layout: next, rows };
  }, [next, rows]);

  const isInPlace = isSame(next, held.layout);
  const isSettled = isInPlace && isSame(rows, held.rows);
  useEffect(() => {
    if (isSettled) return;
    let timer: ReturnType<typeof setTimeout>;
    const arrive = () => {
      const heir = heirOfFocus(latest.current.layout);
      flushSync(() => {
        setHeld(latest.current);
        setIsMoving(false);
      });
      // Without scrolling, as somebody with a finger on the screen has the focus somewhere as well.
      if (heir) lineOf(heir)?.querySelector<HTMLElement>("[role=checkbox]")?.focus({ preventScroll: true });
    };
    const moveWhenCalm = () => {
      const wait = touchedAt.current + CALM_MS - Date.now();
      if (wait > 0) {
        timer = setTimeout(moveWhenCalm, wait);
        return;
      }
      if (isInPlace) return arrive();
      setIsMoving(true);
      timer = setTimeout(arrive, MOVE_MS);
    };
    moveWhenCalm();
    return () => {
      clearTimeout(timer);
      setIsMoving(false);
    };
  }, [isSettled, isInPlace, touchedAt]);

  const layout = withNewcomers(held.layout, rows);
  const current = new Map(rows.map((row) => [row.id, row]));
  const before = new Map(held.rows.map((row) => [row.id, row]));
  const placeOf = (where: Layout, id: string) => where.open.find(({ ids }) => ids.includes(id))?.key;
  return {
    layout,
    isMoving,
    /**
     * `isGone`: it is no longer on the list, and only keeps its place for a moment. `asPlaced` is what it was
     * when the lines last moved, for texts that would change its height.
     */
    rowOf: (id: string): PlacedRow => {
      const row = (current.get(id) ?? before.get(id))!;
      return { row, asPlaced: before.get(id) ?? row, isGone: !current.has(id) };
    },
    isLeaving: (id: string) => isMoving && placeOf(layout, id) !== placeOf(next, id),
  };
}

const isSame = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

const lineOf = (id: string) => document.querySelector<HTMLElement>(`[data-line="${id}"]`);

/**
 * The line that takes the place of the one with the focus, if that one is about to leave. Otherwise, whoever
 * uses a keyboard would start at the top of the page after every tick.
 */
function heirOfFocus(next: Layout): string | undefined {
  const focused = document.activeElement?.closest<HTMLElement>("[data-line]");
  const staying = new Set(next.open.flatMap(({ ids }) => ids));
  if (!focused || staying.has(focused.dataset.line!)) return undefined;
  const lines = [...document.querySelectorAll<HTMLElement>("[data-line]")];
  const at = lines.indexOf(focused);
  return [...lines.slice(at + 1), ...lines.slice(0, at).reverse()].find(({ dataset }) => staying.has(dataset.line!))?.dataset.line;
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
