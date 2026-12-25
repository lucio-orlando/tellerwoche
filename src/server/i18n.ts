import { cookies, headers } from "next/headers";
import type { I18n } from "@/i18n/client";
import { chooseLocale } from "@/i18n/locale";
import { messages } from "@/messages";
import { cookieName } from "./cookies";
import { currentMember } from "./ctx";
import { describeError } from "./errors";

/** Language and texts for this request, for server components. Client components use `useI18n`. */
export async function getI18n(): Promise<I18n> {
  const cookie = (await cookies()).get(cookieName("locale"))?.value;
  const acceptLanguage = (await headers()).get("accept-language");
  const locale = chooseLocale({ stored: await storedLocale(), cookie, acceptLanguage });
  return { locale, t: messages[locale] };
}

/** Never fails, as the page that reports a broken database needs a language too. */
async function storedLocale() {
  try {
    return (await currentMember())?.locale;
  } catch (error) {
    console.error("The stored language could not be read:", describeError(error));
    return undefined;
  }
}
