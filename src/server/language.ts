import { cookies, headers } from "next/headers";
import { chooseLocale, type Locale } from "@/i18n/locale";
import { cookieName } from "./cookies";

/** `stored` is what the login says. Without it, this browser decides. */
export async function languageOfRequest(stored?: Locale | null): Promise<Locale> {
  const cookie = (await cookies()).get(cookieName("locale"))?.value;
  return chooseLocale({ stored, cookie, acceptLanguage: (await headers()).get("accept-language") });
}

/**
 * For everything that is written down for the whole household, such as the texts of the shopping list. They would
 * change with every person who opens it otherwise.
 */
export const inStoredLanguage = <Ctx extends { language: Locale }>(ctx: Ctx): Ctx => ({ ...ctx, language: "de-CH" });
