import { type RefObject, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { askServer } from "@/client/ask-server";
import type { Occasion, SuggestedRecipe } from "@/server/suggestions";

/** So soon after the rows have appeared, nobody can have aimed at one of them. */
const UNAIMED_MS = 300;
const TOUCHES = ["pointerdown", "keydown", "scroll", "wheel"];

type Answer = { asked: string; suggestions: SuggestedRecipe[]; isAbove: boolean };

/**
 * What stands out for this meal. It takes a moment longer than the list below it, and nobody waits for it: if it
 * cannot be loaded, there is none. When it comes late, the rows of the list stay where they are on the screen,
 * and `isAbove` says that something has appeared out of sight.
 *
 * What was good for one meal is not for another, so it goes as soon as the question changes. Whoever changes it
 * does so with `keepRows`.
 */
export function useSuggestions(occasion: Occasion, list: RefObject<HTMLElement | null>, isListThere: boolean) {
  const [answer, setAnswer] = useState<Answer>();
  /** Since when the rows stand there untouched. */
  const untouchedSince = useRef(0);
  /** With what somebody has changed the question, until they touch something else. */
  const changedWith = useRef<HTMLElement>(null);
  const asked = JSON.stringify(occasion);
  const isAnswered = answer?.asked === asked;
  const isAbove = isAnswered && answer.isAbove;

  useEffect(() => {
    // Whoever has just chosen another meal has the finger there, and not on a row.
    untouchedSince.current = Date.now();
    const touch = ({ type }: Event) => {
      untouchedSince.current = 0;
      // The browser scrolls by itself as well. Whoever does it begins with a finger, the wheel or a key.
      if (type !== "scroll") changedWith.current = null;
    };
    for (const kind of TOUCHES) addEventListener(kind, touch, { capture: true, passive: true });
    return () => {
      for (const kind of TOUCHES) removeEventListener(kind, touch, { capture: true });
    };
  }, [isListThere, asked]);

  useEffect(() => {
    let isStopped = false;
    const load = async () => {
      try {
        const response = await askServer("/plan/vorschlaege", { method: "POST", body: asked });
        // Signed out meanwhile: the list notices that as well, and leads to the login.
        if (!response.ok) return;
        const suggestions: SuggestedRecipe[] = await response.json();
        if (isStopped) return;
        const place = (isAbove: boolean) => setAnswer({ asked, suggestions, isAbove });
        const isAimedAt = Date.now() - untouchedSince.current > UNAIMED_MS;
        // The last thing somebody has used would leave the screen if it scrolled together with the rows.
        if (!isAimedAt || !list.current || scrollsWith(list.current, changedWith.current)) return place(false);
        keepInPlace(list.current, () => place(false));
        if (isOutOfSight(list.current)) place(true);
      } catch {
        // The list does without.
      }
    };
    void load();
    return () => {
      isStopped = true;
    };
  }, [asked, list]);

  useEffect(() => {
    const scroller = isAbove && list.current && scrollerOf(list.current);
    if (!scroller) return;
    const look = () => {
      if (!list.current || !isOutOfSight(list.current)) setAnswer((last) => last && { ...last, isAbove: false });
    };
    scroller.addEventListener("scroll", look, { passive: true });
    return () => scroller.removeEventListener("scroll", look);
  }, [isAbove, list]);

  /** `control` is what somebody has just used. If it scrolls together with the rows, it is what has to stay. */
  const keepRows = (control: HTMLElement | null, change: () => void) => {
    changedWith.current = control;
    if (list.current && !scrollsWith(list.current, control)) keepInPlace(list.current, change);
    else change();
  };
  return { suggestions: isAnswered ? answer.suggestions : [], isAbove, keepRows };
}

function keepInPlace(list: HTMLElement, change: () => void) {
  const topOfRows = () => list.querySelector("li")?.getBoundingClientRect().top ?? 0;
  const before = topOfRows();
  flushSync(change);
  const moved = topOfRows() - before;
  const scroller = scrollerOf(list);
  if (moved === 0 || !scroller) return;
  // A short list leaves nothing to scroll otherwise.
  list.style.minHeight = `${scroller.clientHeight}px`;
  scroller.scrollTop += moved;
}

/** Whether what stands above the list begins higher up than one can see. */
function isOutOfSight(list: HTMLElement): boolean {
  const [above, scroller] = [list.previousElementSibling, scrollerOf(list)];
  return above !== null && scroller !== null && above.getBoundingClientRect().top < scroller.getBoundingClientRect().top;
}

const scrollsWith = (list: HTMLElement, control: HTMLElement | null): boolean =>
  control !== null && scrollerOf(list)?.contains(control) === true;

/** What scrolls differs with the height of the sheet. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  const parent = element.parentElement;
  return !parent || getComputedStyle(parent).overflowY === "auto" ? parent : scrollerOf(parent);
}
