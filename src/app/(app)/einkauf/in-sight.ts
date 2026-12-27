import { aboveActionBar } from "@/ui/action-bar";

/**
 * For what holds the lines: whichever of them gets the focus comes out from behind the days at the top, and from behind
 * the bar at the bottom. `scroll-padding` in globals.css adds the navigation and the notes.
 */
export const linesInSight = `${aboveActionBar} max-wide:**:scroll-mt-[calc(8rem+env(safe-area-inset-top))] wide:**:scroll-mt-44`;
