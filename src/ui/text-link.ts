const SHAPE = "inline-flex min-h-11 min-w-11 items-center rounded-tag text-left font-semibold underline underline-offset-4";

/**
 * Words to press that need no button, be it a link or something that happens. They are underlined, and as high as a finger
 * needs. An icon beside them needs a gap.
 */
export const textLinkClass = `${SHAPE} text-ink in-data-day:text-on-day`;

/** In one of the `Notes`, whose surface is ink. */
export const noteLinkClass = `${SHAPE} outline-ground`;
