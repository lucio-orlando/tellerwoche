"use client";

import { type ReactNode, type RefObject, useEffect, useRef, useSyncExternalStore } from "react";

const DONE_ID = "done";

/**
 * Where `DoneNote` belongs. Null until the page is alive. Not from a context: that would change right after the
 * start, and React would then draw every page anew that is still on its way.
 */
export const useDonePlace = () => useSyncExternalStore(() => () => {}, () => document.getElementById(DONE_ID), () => null);

/**
 * Everything that is said outside the page, in one column right above the navigation of a phone, or at the
 * bottom of a wide screen. It takes half of the height at most and then scrolls. What was just done comes first
 * and stays in sight. Each of the `children` is a live region with `className="contents"`, which is always
 * there so that screen readers notice what appears in it, and a note in it has the class `NOTE`.
 */
export function Notes({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useRoomFor(box);
  useNewestInSight(box);
  return (
    <div
      ref={box}
      className="@container pointer-events-none absolute inset-x-0 bottom-full flex max-h-[50dvh] flex-col items-center overflow-y-auto px-3 wide:fixed wide:bottom-3 wide:left-60"
    >
      <div id={DONE_ID} role="status" className="contents" />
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
      const added = changes.flatMap(({ addedNodes }) => [...addedNodes]).findLast((node) => node instanceof HTMLElement);
      if (!added) return;
      const view = box.current!;
      const top = topIn(view, added);
      const below = top + added.offsetHeight - view.scrollTop - view.clientHeight;
      // Of one that is too long, the beginning.
      if (below > 0) view.scrollTop += Math.min(below, top - view.scrollTop);
      else if (top < view.scrollTop) view.scrollTop = top;
    });
    observer.observe(box.current!, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [box]);
}

/** Where it stands once it has stopped moving, which `getBoundingClientRect` does not know. */
function topIn(box: HTMLElement, element: HTMLElement): number {
  const parent = element.offsetParent;
  return element.offsetTop + (parent instanceof HTMLElement && parent !== box ? topIn(box, parent) : 0);
}
