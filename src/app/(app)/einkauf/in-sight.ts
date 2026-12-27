import { aboveActionBar } from "@/ui/action-bar";

/**
 * For what holds the lines: whichever of them gets the focus comes out from behind the header at the top, where that stays
 * in sight, and from behind the bar at the bottom. `scroll-padding` in globals.css adds the navigation and the notes. Notes
 * can take half of the screen, so the room at the top is at most what leaves 4 rem for the line, or it would be pushed out.
 */
export const linesInSight = (headerSticks: boolean) => `${aboveActionBar} ${headerSticks ? BELOW_HEADER : ""}`;

const BELOW_HEADER =
  "max-wide:@min-[20rem]:screen-high:[--header:clamp(0rem,100dvh-14rem-env(safe-area-inset-bottom)-var(--notes,0px),8rem+env(safe-area-inset-top))] " +
  "wide:screen-high:[--header:clamp(0rem,100dvh-10rem-var(--notes,0px),11rem)] **:scroll-mt-(--header,0px)";
