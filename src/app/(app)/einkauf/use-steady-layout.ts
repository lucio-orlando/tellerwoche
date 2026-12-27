import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useCalm } from "@/client/use-calm";
import type { ListMeal } from "@/server/shopping";
import { type Layout, layoutOf, type Row, withNewcomers } from "./rows";

export type PlacedRow = { row: Row; asPlaced: Row; isGone: boolean };

/** As long as the transition of a line that leaves. */
const MOVE_MS = 200;

/**
 * Where the lines stand on the screen. What is ticked, comes or goes changes this only while nobody touches the
 * list, so that no other line slides under a finger. Until then, a tick shows where it was made, and can be
 * taken back there. A line that somebody else has removed keeps its place as well, and each keeps its height.
 * The days of the lines go by the same `meals` for as long.
 */
export function useSteadyLayout(rows: Row[], meals: ListMeal[], hasEnded: boolean) {
  const next = useMemo(() => layoutOf(rows), [rows]);
  const [held, setHeld] = useState({ layout: next, rows, meals, hasEnded });
  const [isMoving, setIsMoving] = useState(false);
  const whenCalm = useCalm();
  const latest = useRef(held);
  useEffect(() => {
    latest.current = { layout: next, rows, meals, hasEnded };
  }, [next, rows, meals, hasEnded]);

  const isInPlace = isSame(next, held.layout);
  const isSettled = isInPlace && isSame(rows, held.rows) && isSame(meals, held.meals) && hasEnded === held.hasEnded;
  useEffect(() => {
    if (isSettled) return;
    let moving: ReturnType<typeof setTimeout>;
    const arrive = () => {
      const placeOfFocus = whereFocusGoes(latest.current.layout);
      flushSync(() => {
        setHeld(latest.current);
        setIsMoving(false);
      });
      // Without scrolling, as somebody with a finger on the screen has the focus somewhere as well.
      placeOfFocus?.()?.focus({ preventScroll: true });
    };
    const giveUp = whenCalm(() => {
      if (isInPlace) return arrive();
      setIsMoving(true);
      moving = setTimeout(arrive, MOVE_MS);
    });
    return () => {
      giveUp();
      clearTimeout(moving);
      setIsMoving(false);
    };
  }, [isSettled, isInPlace, whenCalm]);

  const layout = withNewcomers(held.layout, rows);
  const current = new Map(rows.map((row) => [row.id, row]));
  const before = new Map(held.rows.map((row) => [row.id, row]));
  const placeOf = (where: Layout, id: string) => where.open.find(({ ids }) => ids.includes(id))?.key;
  return {
    layout,
    isMoving,
    /** What there was when the lines last moved. */
    placed: { rows: held.rows, meals: held.meals },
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
 * that takes its place gets it, or what says that all is done after the very last tick. If none is left of the
 * only day in view, the whole list comes back, and its first line gets the focus, as it does in place of the
 * button of that day. Finds that once the lines have moved, and is null if the line stays.
 */
function whereFocusGoes(next: Layout): (() => HTMLElement | null) | null {
  const first = next.open[0]?.ids[0];
  const allDone = () => document.querySelector<HTMLElement>("[data-all-done]");
  const button = document.activeElement?.closest("[data-day-button]");
  if (button) return () => (button.isConnected ? null : first ? tickOf(first) : allDone());
  const focused = document.activeElement?.closest<HTMLElement>("[data-line]");
  if (!focused) return null;
  const isSettled = focused.closest("[data-settled]") !== null;
  const peers = new Set(isSettled ? next.settled : next.open.flatMap(({ ids }) => ids));
  const own = focused.dataset.line!;
  if (peers.has(own)) return null;
  // Own items are hidden while only one day is in view.
  const ids = [...document.querySelectorAll<HTMLElement>("[data-line]:not([hidden] *)")].map(({ dataset }) => dataset.line!);
  const at = ids.indexOf(own);
  const heir = [...ids.slice(at + 1), ...ids.slice(0, at).reverse()].find((id) => peers.has(id)) ?? (isSettled ? undefined : first);
  return () => (heir ? tickOf(heir) : (allDone() ?? tickOf(own)));
}
