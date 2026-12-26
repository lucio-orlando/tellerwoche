import { type RefObject, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Occasion, SuggestedRecipe } from "@/server/suggestions";

/** So soon after the rows have appeared, nobody can have aimed at one of them. */
const UNAIMED_MS = 300;
const TOUCHES = ["pointerdown", "keydown", "scroll", "wheel"];

/**
 * What stands out for this meal. It takes a moment longer than the list below it, and nobody waits for it: if it
 * cannot be loaded, there is none. When it comes late, the rows of the list stay where they are on the screen,
 * and `isAbove` says that something has appeared out of sight.
 */
export function useSuggestions(occasion: Occasion, list: RefObject<HTMLElement | null>, isListThere: boolean) {
  const [suggestions, setSuggestions] = useState<SuggestedRecipe[]>([]);
  const [isAbove, setIsAbove] = useState(false);
  /** Since when the rows stand there untouched. */
  const untouchedSince = useRef(0);
  const asked = JSON.stringify(occasion);

  useEffect(() => {
    // Whoever has just chosen another day has the finger there, and not on a row.
    untouchedSince.current = Date.now();
    const touch = () => {
      untouchedSince.current = 0;
    };
    for (const kind of TOUCHES) addEventListener(kind, touch, { capture: true, passive: true });
    return () => {
      for (const kind of TOUCHES) removeEventListener(kind, touch, { capture: true });
    };
  }, [isListThere, asked]);

  useEffect(() => {
    const request = new AbortController();
    const show = (next: SuggestedRecipe[]) => {
      const isAimedAt = Date.now() - untouchedSince.current > UNAIMED_MS;
      const place = () => setSuggestions(next);
      if (isAimedAt && list.current) setIsAbove(keepInPlace(list.current, place));
      else place();
    };
    const load = async () => {
      try {
        const response = await fetch("/plan/vorschlaege", { method: "POST", body: asked, signal: request.signal });
        // Signed out meanwhile: the list notices that as well, and leads to the login.
        show(response.ok ? await response.json() : []);
      } catch {
        // What was good for the day before is not for this one.
        if (!request.signal.aborted) show([]);
      }
    };
    void load();
    return () => request.abort();
  }, [asked, list]);

  useEffect(() => {
    const scroller = isAbove && list.current && scrollerOf(list.current);
    if (!scroller) return;
    const from = scroller.scrollTop;
    const look = () => {
      if (scroller.scrollTop < from - 1) setIsAbove(false);
    };
    scroller.addEventListener("scroll", look, { passive: true });
    return () => scroller.removeEventListener("scroll", look);
  }, [isAbove, list]);

  return { suggestions, isAbove };
}

/** Whether what now stands above the list is out of sight. */
function keepInPlace(list: HTMLElement, change: () => void): boolean {
  const topOfRows = () => list.querySelector("li")?.getBoundingClientRect().top ?? 0;
  const before = topOfRows();
  flushSync(change);
  const moved = topOfRows() - before;
  const scroller = scrollerOf(list);
  if (moved === 0 || !scroller) return false;
  // A short list leaves nothing to scroll otherwise.
  list.style.minHeight = `${scroller.clientHeight}px`;
  scroller.scrollTop += moved;
  const above = list.previousElementSibling;
  return above !== null && above.getBoundingClientRect().top < scroller.getBoundingClientRect().top;
}

/** What scrolls differs with the height of the sheet. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  const parent = element.parentElement;
  return !parent || getComputedStyle(parent).overflowY === "auto" ? parent : scrollerOf(parent);
}
