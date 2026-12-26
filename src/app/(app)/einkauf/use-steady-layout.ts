import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Layout, layoutOf, type Row, withNewcomers } from "./rows";

export type PlacedRow = { row: Row; asPlaced: Row; isGone: boolean };

/** For so long after the last touch, every line stays where it is. */
const CALM_MS = 3000;
/** As long as the transition of a line that leaves. */
const MOVE_MS = 200;

/**
 * Where the lines stand on the screen. What is ticked, comes or goes changes this only while nobody touches the
 * list, so that no other line slides under a finger. Until then, a tick shows where it was made, and can be
 * taken back there. A line that somebody else has removed keeps its place as well, and each keeps its height.
 */
export function useSteadyLayout(rows: Row[], hasEnded: boolean) {
  const next = useMemo(() => layoutOf(rows), [rows]);
  const [held, setHeld] = useState({ layout: next, rows, hasEnded });
  const [isMoving, setIsMoving] = useState(false);
  const touchedAt = useTouches();
  const latest = useRef(held);
  useEffect(() => {
    latest.current = { layout: next, rows, hasEnded };
  }, [next, rows, hasEnded]);

  const isInPlace = isSame(next, held.layout);
  const isSettled = isInPlace && isSame(rows, held.rows) && hasEnded === held.hasEnded;
  useEffect(() => {
    if (isSettled) return;
    let timer: ReturnType<typeof setTimeout>;
    const arrive = () => {
      const placeOfFocus = whereFocusGoes(latest.current.layout);
      flushSync(() => {
        setHeld(latest.current);
        setIsMoving(false);
      });
      // Without scrolling, as somebody with a finger on the screen has the focus somewhere as well.
      placeOfFocus?.()?.focus({ preventScroll: true });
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
    /** The card that says so pushes all lines down, for example at midnight. It leaves at once, as somebody has asked for that. */
    hasEnded: hasEnded && held.hasEnded,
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

const tickOf = (id: string) => document.querySelector<HTMLElement>(`[data-line="${id}"] [role=checkbox]`);

/**
 * Whoever uses a keyboard would start at the top of the page if the line with the focus leaves. Then the line
 * that takes its place gets it, or what says that all is done after the very last tick. Finds that once the
 * lines have moved, and is null if the line stays.
 */
function whereFocusGoes(next: Layout): (() => HTMLElement | null) | null {
  const focused = document.activeElement?.closest<HTMLElement>("[data-line]");
  if (!focused) return null;
  const isSettled = focused.closest("[data-settled]") !== null;
  const peers = new Set(isSettled ? next.settled : next.open.flatMap(({ ids }) => ids));
  const own = focused.dataset.line!;
  if (peers.has(own)) return null;
  const ids = [...document.querySelectorAll<HTMLElement>("[data-line]")].map(({ dataset }) => dataset.line!);
  const at = ids.indexOf(own);
  const heir = [...ids.slice(at + 1), ...ids.slice(0, at).reverse()].find((id) => peers.has(id));
  return () => (heir ? tickOf(heir) : (document.querySelector<HTMLElement>("[data-all-done]") ?? tickOf(own)));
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
