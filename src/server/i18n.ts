import { cache } from "react";
import type { I18n } from "@/i18n/client";
import type { Locale } from "@/i18n/locale";
import { type Messages, messages } from "@/messages";
import { currentLogin } from "./ctx";
import { describeError } from "./errors";
import { languageOfRequest } from "./language";

export type ServerI18n = { locale: Locale; t: Messages };

/**
 * Language and texts for server components, worked out once per request. Client components use
 * `useI18n`.
 */
export const getI18n = cache(async (): Promise<ServerI18n> => {
  const locale = (await languageOfLogin()) ?? (await languageOfRequest());
  return { locale, t: messages[locale] };
});

/** What `useI18n` gets. */
export function forBrowser({ locale, t: { mail: _mail, activity: _activity, events: _events, ranking: _ranking, ...t } }: ServerI18n): I18n {
  return { locale, t };
}

/** Never fails, as the page that reports a broken database needs a language too. */
async function languageOfLogin(): Promise<Locale | undefined> {
  try {
    return (await currentLogin())?.ctx.language;
  } catch (error) {
    console.error("The stored language could not be read:", describeError(error));
    return undefined;
  }
}
