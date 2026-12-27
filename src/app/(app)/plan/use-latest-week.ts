import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { askServer } from "@/client/ask-server";
import { patiently } from "@/client/patiently";
import { useCalm } from "@/client/use-calm";
import { useComingBack } from "@/client/use-fresh-page";
import { useLookAgain } from "@/client/use-look-again";
import { useWhileVisible } from "@/client/use-while-visible";
import { PERSON_HEADER } from "@/person-header";
import { isShown } from "./in-view";
import type { WeekData } from "./week-data";

const NEWS_MS = 60_000;
/** Whoever looks at the page again would otherwise wait for the next minute. */
const STALE_MS = 10_000;

/**
 * The week as it is now, starting with the one that the page has brought. Others plan as well, so it is read about
 * once a minute while somebody can see it. Not while a sheet is open: what is chosen there belongs to what was seen.
 */
export function useLatestWeek(read: WeekData, isSheetOpen: boolean): WeekData {
  const lookAgain = useLookAgain();
  const whenCalm = useCalm();
  const [news, setNews] = useState({ since: read, week: read });
  // What the page brings later, after a change or for another week, is newer.
  const week = news.since === read ? news.week : read;
  /** Another object after everything that makes an answer too old. */
  const seen = useRef<{ isSheetOpen: boolean }>(null);
  useEffect(() => {
    seen.current = { isSheetOpen };
    return () => {
      seen.current = null;
    };
  }, [week, isSheetOpen]);

  const look = async () => {
    const asked = seen.current;
    if (!asked || asked.isSheetOpen) return;
    // Without an answer, what is here still helps.
    const answer = await patiently(readWeek(week.viewerId)).catch(() => null);
    if (!answer) return;
    whenCalm(() => {
      if (seen.current !== asked) return;
      if (answer === "notTheirs") lookAgain();
      else if (answer !== JSON.stringify(week)) inPlace(() => flushSync(() => setNews({ since: read, week: JSON.parse(answer) as WeekData })));
    });
  };
  useWhileVisible(() => void look(), NEWS_MS);
  // Behind an open sheet, which stays as it is, the page gets the week by itself.
  useComingBack(() => (isSheetOpen ? lookAgain() : void look()), STALE_MS);
  return week;
}

/** As text, to compare it. "notTheirs" if somebody else has signed in, who needs a page of their own. */
async function readWeek(viewerId: string): Promise<string | "notTheirs" | null> {
  const response = await askServer(`/plan/woche${location.search}`, { cache: "no-store", headers: { [PERSON_HEADER]: viewerId } });
  if (response.status === 409) return "notTheirs";
  return response.ok ? response.text() : null;
}

/**
 * Changes the week so that what somebody looks at stays where it is on the screen. If a meal takes the focus with
 * it, its day gets it.
 */
function inPlace(change: () => void) {
  const view = document.querySelector("[data-week]");
  if (!view) return change();
  // On a wide screen also by the bar at the top, which the padding makes room for.
  const covered = Math.max(view.querySelector("header")?.getBoundingClientRect().bottom ?? 0, parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
  const places = [...view.querySelectorAll("section, li, dl")]
    .filter(isShown)
    .map((element) => ({ element, top: element.getBoundingClientRect().top }))
    .filter(({ top }) => top >= covered);
  const focused = view.contains(document.activeElement) ? document.activeElement : null;
  const day = focused?.closest("section") ?? view;
  change();
  const kept = places.find(({ element }) => element.isConnected && isShown(element));
  if (kept) scrollBy({ top: kept.element.getBoundingClientRect().top - kept.top, behavior: "instant" });
  // At midnight, the day itself closes.
  if (!focused || (focused.isConnected && isShown(focused))) return;
  const heirs = [day, view].flatMap((place) => [...place.querySelectorAll<HTMLElement>("[data-add], h2 button")]);
  heirs.find(isShown)?.focus({ preventScroll: true });
}
