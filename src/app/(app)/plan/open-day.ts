import { useState, useSyncExternalStore } from "react";
import { mondayOf } from "@/domain/dates";
import type { WeekData } from "./week-data";

// Which band is open on a phone. It is kept outside the page, so that somebody who comes back from the list finds the
// week as they have left it. Loading the app again starts anew, and so does the next day.

/** `today` is the day on which it was opened. */
type Opened = { today: string; openDay: string | null };

/** By person and week, as the app stays loaded when somebody else signs in. */
const openedIn = new Map<string, Opened>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** One day at most: today at first, and in another week none. `open` can also be told a day of another week, which it opens there. */
export function useOpenDay({ monday, today, viewerId }: Pick<WeekData, "monday" | "today" | "viewerId">): { openDay: string | null; open: (date: string | null) => void } {
  const keyOf = (monday: string) => `${viewerId} ${monday}`;
  const opened = useSyncExternalStore(subscribe, () => openedIn.get(keyOf(monday)), () => undefined);
  const atFirst = mondayOf(today) === monday ? today : null;
  return {
    openDay: opened?.today === today ? opened.openDay : atFirst,
    open(date) {
      openedIn.set(keyOf(date ? mondayOf(date) : monday), { today, openDay: date });
      for (const listener of listeners) listener();
    },
  };
}

/**
 * Which day is really open, as not every day can be. What was just planned on an empty day arrives a moment after that
 * day was opened. Until then, the one before stays open, so that the week moves only once.
 */
export function useShownDay(openDay: string | null, today: string, canOpen: (date: string) => boolean): string | null {
  const [shown, setShown] = useState<{ date: string | null; today: string }>({ date: null, today });
  const before = shown.today === today ? shown.date : null;
  const date = openDay && ([openDay, before].find((date) => date && canOpen(date)) ?? null);
  if (date !== shown.date || today !== shown.today) setShown({ date, today });
  return date;
}
