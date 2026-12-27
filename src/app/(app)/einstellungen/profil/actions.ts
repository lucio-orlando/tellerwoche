"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { answerForPage } from "@/forms/answer-for-page";
import { type FormState, text } from "@/forms/form-state";
import { LOCALES } from "@/i18n/locale";
import { expiredCookie, localeCookie } from "@/server/cookies";
import { savePerson } from "@/server/people";
import { saveLocale } from "@/server/profile";

const input = z.enum([...LOCALES, "browser"]);

/** Saves the name, and the language of the login and of this browser, which counts before the next login. */
export async function saveProfileAction(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { name: text(form, "name").trim(), locale: text(form, "locale") };
  return answerForPage(
    form,
    async (ctx) => {
      const choice = input.parse(values.locale);
      const locale = choice === "browser" ? null : choice;
      await savePerson(ctx, { id: ctx.personId, name: values.name });
      await saveLocale(ctx, locale);
      // This also makes Next.js render the page again, in the new language and with the new name.
      (await cookies()).set(locale ? localeCookie(locale) : expiredCookie("locale"));
      return { success: "saved", values };
    },
    values,
  );
}
