/**
 * For what holds something that can have the focus: it comes out from behind the navigation of a phone, and from behind
 * the bar where that stays in sight. While there are notes, `scroll-padding-bottom` counts them and the navigation
 * already, see `Notes`. Counted twice, they would push it out at the top of a low screen.
 */
export const aboveBar =
  "max-wide:**:scroll-mb-[calc(0.5rem+max(0px,4rem+env(safe-area-inset-bottom)-var(--notes,0px)))] " +
  "max-wide:@min-[18rem]:screen-high:**:scroll-mb-[calc(5rem+max(0px,4rem+env(safe-area-inset-bottom)-var(--notes,0px)))] " +
  "wide:**:scroll-mb-4";

/**
 * For what holds the rows: they also come out from behind the search, where that stays in sight. On wide screens,
 * `scroll-padding-top` adds the bar with the navigation.
 */
export const rowsInSight =
  `${aboveBar} max-wide:@min-[15rem]:screen-high:**:scroll-mt-[calc(5rem+env(safe-area-inset-top))] wide:screen-high:**:scroll-mt-20`;
