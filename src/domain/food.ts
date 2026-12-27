/** Where a food is found in the shop. */
export const SECTIONS = [
  "gemuese_fruechte", "fleisch_fisch", "milch_eier", "brot", "vorrat",
  "gewuerze_oel", "tiefkuehl", "getraenke", "snacks", "sonstiges",
] as const;
export type Section = (typeof SECTIONS)[number];
/** With a bit of everything in them, so that they do not tell whether a food is a vegetable. */
export const MIXED_SECTIONS: readonly Section[] = ["vorrat", "tiefkuehl", "sonstiges"];
/** For the names that a household gives them. */
export const MAX_SECTION_NAME_LENGTH = 40;

/** How the stock is kept: as an estimated amount, or only as there, low or out. */
export const TRACKINGS = ["amount", "simple"] as const;
export type Tracking = (typeof TRACKINGS)[number];

const SIMPLY_TRACKED: readonly Section[] = ["gewuerze_oel", "snacks", "milch_eier", "getraenke"];

export const defaultTracking = (section: Section): Tracking =>
  SIMPLY_TRACKED.includes(section) ? "simple" : "amount";
