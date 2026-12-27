/**
 * For what stands below a header that stays in sight, and that is as high as `--header`: whatever gets the focus in it
 * comes out from behind the header. Notes can take half of the screen, so the room for that is at most what leaves 4 rem
 * for what has the focus, or it would be pushed out at the other end.
 */
export const belowHeader =
  "max-wide:**:scroll-mt-[clamp(0rem,100dvh-9.25rem-var(--navigation)-env(safe-area-inset-bottom)-var(--notes,0px),var(--header,0rem))] " +
  "wide:**:scroll-mt-[clamp(0rem,100dvh-10rem-var(--notes,0px),var(--header,0rem))]";
