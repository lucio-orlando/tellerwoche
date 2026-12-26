"use client";

import { createContext, type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";

type Place = { done: HTMLElement | null; setDone: (done: HTMLElement | null) => void };
const PlaceContext = createContext<Place | null>(null);

/** Around the app, so that every page can say something in the one place for it, see `Notes`. */
export function NotesProvider({ children }: { children: ReactNode }) {
  const [done, setDone] = useState<HTMLElement | null>(null);
  return <PlaceContext value={{ done, setDone }}>{children}</PlaceContext>;
}

/** Where `DoneNote` belongs. Null until the page is alive. */
export const useDonePlace = () => useContext(PlaceContext)?.done ?? null;

/**
 * Everything that is said outside the page, in one column right above the navigation of a phone, or at the
 * bottom of a wide screen. It takes half of the height at most and then scrolls. What was just done comes first
 * and stays in sight. Each of the `children` is a live region with `className="contents"`, which is always
 * there so that screen readers notice what appears in it, and a note in it has the class `NOTE`.
 */
export function Notes({ children }: { children: ReactNode }) {
  const setDone = useContext(PlaceContext)?.setDone;
  const box = useRef<HTMLDivElement>(null);
  useRoomFor(box);
  useNewestInSight(box);
  return (
    <div
      ref={box}
      className="@container pointer-events-none absolute inset-x-0 bottom-full flex max-h-[50dvh] flex-col items-center overflow-y-auto px-3 wide:fixed wide:bottom-3 wide:left-60"
    >
      <div ref={setDone} role="status" className="contents" />
      {children}
    </div>
  );
}

export const NOTE = "pointer-events-auto mb-3 shrink-0 animate-rise rounded-control";

/**
 * Leaves room for the notes at the end of the page, as `--notes`, so that its last line can be reached. Whatever
 * gets the focus is scrolled to above them.
 */
function useRoomFor(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const { style } = document.documentElement;
    const observer = new ResizeObserver(() => {
      const { height, top } = box.current!.getBoundingClientRect();
      style.setProperty("--notes", `${height}px`);
      style.scrollPaddingBottom = height > 0 ? `${innerHeight - top}px` : "";
    });
    observer.observe(box.current!);
    return () => {
      observer.disconnect();
      style.removeProperty("--notes");
      style.scrollPaddingBottom = "";
    };
  }, [box]);
}

/** What is new must not stay below the edge because older notes need all the room. */
function useNewestInSight(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const observer = new MutationObserver((changes) => {
      const added = changes.flatMap(({ addedNodes }) => [...addedNodes]).findLast((node) => node instanceof Element);
      if (!added) return;
      const view = box.current!.getBoundingClientRect();
      const note = added.getBoundingClientRect();
      // Of one that is too long, the beginning.
      if (note.bottom > view.bottom) box.current!.scrollTop += Math.min(note.bottom - view.bottom, note.top - view.top);
      else if (note.top < view.top) box.current!.scrollTop += note.top - view.top;
    });
    observer.observe(box.current!, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [box]);
}
