/** The languages of the interface, each with its own name for itself. The first is the default. */
export const LOCALE_NAMES = { "de-CH": "Deutsch", en: "English", es: "Español" } as const;

export type Locale = keyof typeof LOCALE_NAMES;
export const LOCALES = Object.keys(LOCALE_NAMES) as [Locale, ...Locale[]];

/** For the `lang` of a text. Browsers know better how to cut German words than those of a single country. */
export type Lang = "de" | "en" | "es";
export const langOf = (locale: Locale) => languageOf(locale) as Lang;

type Wishes = { stored?: string | null; cookie?: string; acceptLanguage?: string | null };

/** What the login says, else the cookie, else the browser, else German. Unknown values are ignored. */
export function chooseLocale({ stored, cookie, acceptLanguage }: Wishes): Locale {
  const isKnown = (value: unknown): value is Locale => LOCALES.includes(value as Locale);
  return [stored, cookie].find(isKnown) ?? browserLocale(acceptLanguage ?? "") ?? LOCALES[0];
}

// Browsers send far less. Anyone can send more, and it is read on every page.
const MAX_HEADER_LENGTH = 200;

/** The best match for a header such as `fr-CH, es;q=0.9, en;q=0.8`. Regions do not matter. */
function browserLocale(acceptLanguage: string): Locale | undefined {
  return acceptLanguage
    .slice(0, MAX_HEADER_LENGTH)
    .split(",")
    .map((entry) => {
      const [tag = "", quality = "q=1"] = entry.split(";").map((part) => part.trim());
      return {
        locale: LOCALES.find((locale) => languageOf(locale) === languageOf(tag)),
        quality: Number(quality.replace("q=", "")),
      };
    })
    .filter(({ quality }) => quality > 0)
    .sort((a, b) => b.quality - a.quality)
    .find(({ locale }) => locale)?.locale;
}

const languageOf = (tag: string) => tag.toLowerCase().split("-")[0];
