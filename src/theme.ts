/** How the app looks on a device: light, dark, or as the device itself. */
const CHOSEN = ["light", "dark"] as const;
export const THEMES = [...CHOSEN, "auto"] as const;

export type Theme = (typeof THEMES)[number];

/** What the cookie says. Without one, or with an unknown value, the app follows the device. */
export const readTheme = (value: string | undefined): Theme => CHOSEN.find((theme) => theme === value) ?? "auto";
