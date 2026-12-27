import { useSyncExternalStore } from "react";
import { mondayOf } from "@/domain/dates";
import type { WeekData } from "./week-data";

// Which band is open on a phone. It is kept outside the page, so that somebody who comes back from the list finds the
// week as they have left it. Loading the app again starts anew, and so does the next day.

/** `today` is the day on which it was opened. */
type Opened = { today: string; openDay: string | null };

const openedByWeek = new Map<string, Opened>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** One day at most: today at first, and in another week none. `open` can also be told a day of another week, which it opens there. */
export function useOpenDay({ monday, today }: Pick<WeekData, "monday" | "today">): { openDay: string | null; open: (date: string | null) => void } {
  const opened = useSyncExternalStore(subscribe, () => openedByWeek.get(monday), () => undefined);
  const atFirst = mondayOf(today) === monday ? today : null;
  return {
    openDay: opened?.today === today ? opened.openDay : atFirst,
    open(date) {
      openedByWeek.set(date ? mondayOf(date) : monday, { today, openDay: date });
      for (const listener of listeners) listener();
    },
  };
}
