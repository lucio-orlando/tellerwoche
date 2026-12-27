"use server";

import { refresh } from "next/cache";
import { answer, type FormState, text } from "@/forms/form-state";
import type { Locale } from "@/i18n/locale";
import { requireMember } from "@/server/ctx";
import { AiOffError } from "@/server/import/resolve-lines";
import { setRecipeLanguage } from "@/server/recipe-translations";
import { startCatchUp } from "@/server/translation-queue";

export async function setLanguageAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await setRecipeLanguage(ctx, { language: text(form, "language") as Locale, isOn: text(form, "isOn") === "yes" });
    refresh();
    return {};
  });
}

/** `languages` are those whose cost the page has shown. */
export async function catchUpAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    try {
      await startCatchUp(ctx, text(form, "languages").split(" ") as Locale[]);
    } catch (error) {
      // The page itself says that AI is off.
      if (!(error instanceof AiOffError)) throw error;
    }
    refresh();
    return {};
  });
}
