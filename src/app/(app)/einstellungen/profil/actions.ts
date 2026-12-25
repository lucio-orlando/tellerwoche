"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { answer, type FormState, text } from "@/forms/form-state";
import { LOCALES } from "@/i18n/locale";
import { expiredCookie, localeCookie } from "@/server/cookies";
import { requireMember } from "@/server/ctx";
import { saveLocale } from "@/server/profile";

const input = z.enum([...LOCALES, "browser"]);

/** Changes the language of the login and of this browser, which counts before the next login. */
export async function saveLanguageAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    const choice = input.parse(text(form, "locale"));
    const locale = choice === "browser" ? null : choice;
    await saveLocale(ctx, locale);
    // This also makes Next.js render the page again, in the new language.
    (await cookies()).set(locale ? localeCookie(locale) : expiredCookie("locale"));
    return { success: "saved", values: { locale: choice } };
  });
}
