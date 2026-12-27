import { useState } from "react";

/**
 * Which of the days is the only one in view, or null for all. The choice ends by itself with a day that is no longer
 * among them, and does not come back with it. `hasRunOut` says so until somebody chooses again.
 */
export function useDayChoice(days: string[]) {
  const [{ day, hasRunOut }, setChoice] = useState<{ day: string | null; hasRunOut: boolean }>({ day: null, hasRunOut: false });
  // Before anything is drawn, so that there is no moment with an empty list.
  if (day !== null && !days.includes(day)) setChoice({ day: null, hasRunOut: true });
  return {
    day,
    hasRunOut,
    /** Null shows all days. */
    choose: (next: string | null) => setChoice({ day: next, hasRunOut: false }),
  };
}
