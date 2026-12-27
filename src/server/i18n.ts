import { cookies, headers } from "next/headers";
import { cache } from "react";
import type { I18n } from "@/i18n/client";
import { chooseLocale } from "@/i18n/locale";
import { messages } from "@/messages";
import { cookieName } from "./cookies";
import { currentLogin } from "./ctx";
import { describeError } from "./errors";

/**
 * Language and texts for server components, worked out once per request. Client components use
 * `useI18n`.
 */
export const getI18n = cache(async (): Promise<I18n> => {
  const cookie = (await cookies()).get(cookieName("locale"))?.value;
  const acceptLanguage = (await headers()).get("accept-language");
  const locale = chooseLocale({ stored: await storedLocale(), cookie, acceptLanguage });
  const { mail: _onlyInMails, ...t } = messages[locale];
  return { locale, t };
});

/** Never fails, as the page that reports a broken database needs a language too. */
async function storedLocale() {
  try {
    return (await currentLogin())?.ctx.locale;
  } catch (error) {
    console.error("The stored language could not be read:", describeError(error));
    return undefined;
  }
}
