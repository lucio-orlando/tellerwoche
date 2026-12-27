import { cookies, headers } from "next/headers";
import { cache } from "react";
import type { I18n } from "@/i18n/client";
import { chooseLocale, type Locale } from "@/i18n/locale";
import { type Messages, messages } from "@/messages";
import { cookieName } from "./cookies";
import { currentLogin } from "./ctx";
import { describeError } from "./errors";

export type ServerI18n = { locale: Locale; t: Messages };

/**
 * Language and texts for server components, worked out once per request. Client components use
 * `useI18n`.
 */
export const getI18n = cache(async (): Promise<ServerI18n> => {
  const cookie = (await cookies()).get(cookieName("locale"))?.value;
  const acceptLanguage = (await headers()).get("accept-language");
  const locale = chooseLocale({ stored: await storedLocale(), cookie, acceptLanguage });
  return { locale, t: messages[locale] };
});

/** What `useI18n` gets. */
export function forBrowser({ locale, t: { mail: _mail, activity: _activity, events: _events, ranking: _ranking, ...t } }: ServerI18n): I18n {
  return { locale, t };
}

/** Never fails, as the page that reports a broken database needs a language too. */
async function storedLocale() {
  try {
    return (await currentLogin())?.ctx.locale;
  } catch (error) {
    console.error("The stored language could not be read:", describeError(error));
    return undefined;
  }
}
