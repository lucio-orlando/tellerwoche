"use client";

import { type ReactNode, type RefObject, useEffect, useRef, useSyncExternalStore } from "react";

const DONE_ID = "done";
const OFFER_ID = "offer";

/** Null until the page is alive. */
const usePlace = (id: string) => useSyncExternalStore(() => () => {}, () => document.getElementById(id), () => null);

/**
 * Where the two parts of `DoneNote` belong. Not from a context: that would change right after the start, and
 * React would then draw every page anew that is still on its way.
 */
export const useDonePlaces = () => ({ done: usePlace(DONE_ID), offer: usePlace(OFFER_ID) });

/**
 * Everything that is said outside the page, in one column right above the navigation of a phone, or at the
 * bottom of a wide screen. It takes half of the height at most and then scrolls. What was just done comes first
 * and stays in sight. Each of the `children` is a live region with the class `NOTE_REGION`, which is always
 * there so that screen readers notice what appears in it, and a note in it has the class `NOTE`.
 */
export function Notes({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useRoomFor(box);
  useNewestInSight(box);
  return (
    <div
      ref={box}
      className="@container pointer-events-none absolute inset-x-0 bottom-full flex max-h-[50dvh] flex-col items-center overflow-y-auto px-3 wide:fixed wide:bottom-0 wide:mb-3"
    >
      <div id={DONE_ID} role="status" className={`${NOTE_REGION} sticky top-0 z-10`} />
      <div id={OFFER_ID} role="status" className={NOTE_REGION} />
      {children}
    </div>
  );
}

/** A box of its own, as not every screen reader knows a live region with `display: contents`. */
export const NOTE_REGION = "flex w-full shrink-0 flex-col items-center";

/** A pill in ink, whose corners stay round when the words need more than one line. */
export const NOTE = "pointer-events-auto mb-3 shrink-0 animate-rise rounded-[1.625rem] bg-ink text-ground forced-colors:border-2";

/**
 * Leaves room for the notes at the end of the page, as `--notes`, so that its last line can be reached. Whatever
 * gets the focus is scrolled to above them, see `scroll-padding-bottom` in globals.css.
 */
function useRoomFor(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    // The ref is empty once the notes are gone, and the browser can measure them once more before this is cleared up.
    const view = box.current!;
    const { style } = document.documentElement;
    const observer = new ResizeObserver(() => {
      const { height } = view.getBoundingClientRect();
      // On a wide screen they stand a little above its edge.
      const below = height > 0 ? parseFloat(getComputedStyle(view).marginBottom) : 0;
      style.setProperty("--notes", `${height + below}px`);
    });
    observer.observe(view);
    return () => {
      observer.disconnect();
      style.removeProperty("--notes");
    };
  }, [box]);
}

/** What is new must not stay below the edge because older notes need all the room. */
function useNewestInSight(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const view = box.current!;
    const observer = new MutationObserver((changes) => {
      const added = changes.flatMap(({ addedNodes }) => [...addedNodes]).findLast((node) => node instanceof HTMLElement);
      if (!added) return;
      const top = topIn(view, added);
      const below = top + added.offsetHeight - view.scrollTop - view.clientHeight;
      // If it is too long for the view, its beginning is shown.
      if (below > 0) view.scrollTop += Math.min(below, top - view.scrollTop);
      else if (top < view.scrollTop) view.scrollTop = top;
    });
    observer.observe(view, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [box]);
}

/** Where it stands once it has stopped moving, which `getBoundingClientRect` does not know. */
function topIn(box: HTMLElement, element: HTMLElement): number {
  const parent = element.offsetParent;
  return element.offsetTop + (parent instanceof HTMLElement && parent !== box ? topIn(box, parent) : 0);
}
