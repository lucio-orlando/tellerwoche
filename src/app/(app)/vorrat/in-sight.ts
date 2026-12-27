/**
 * For what holds the rows: whichever of them gets the focus comes out from behind the search at the top, and from behind
 * the bar and the notes at the bottom. On wide screens, `scroll-padding-top` adds the bar with the navigation.
 */
export const rowsInSight =
  "max-wide:**:scroll-mt-[calc(5rem+env(safe-area-inset-top))] max-wide:**:scroll-mb-[calc(9.5rem+env(safe-area-inset-bottom)+var(--notes,0px))] " +
  "wide:**:scroll-mt-20 wide:**:scroll-mb-[calc(1rem+var(--notes,0px))]";
