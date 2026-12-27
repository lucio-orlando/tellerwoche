import { aboveActionBar } from "@/ui/action-bar";
import { belowHeader } from "@/ui/below-header";

/** For what holds the rows: whichever of them gets the focus comes out from behind the search, where that stays in sight, and the bar. */
export const rowsInSight =
  `${aboveActionBar} ${belowHeader} ` +
  "max-wide:@min-[15rem]:screen-high:[--header:calc(5rem+env(safe-area-inset-top))] wide:screen-high:[--header:5rem]";
