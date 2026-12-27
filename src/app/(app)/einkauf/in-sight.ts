import { aboveActionBar } from "@/ui/action-bar";
import { belowHeader } from "@/ui/below-header";

/** For what holds the lines: whichever of them gets the focus comes out from behind the header, if that stays in sight, and the bar. */
export const linesInSight = (headerSticks: boolean) => `${aboveActionBar} ${belowHeader} ${headerSticks ? HEADER : ""}`;

const HEADER = "max-wide:@min-[20rem]:screen-high:[--header:calc(8rem+env(safe-area-inset-top))] wide:screen-high:[--header:11rem]";
