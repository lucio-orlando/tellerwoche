"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { SECTIONS } from "@/domain/food";
import { afterConflict } from "@/forms/after-conflict";
import { answer, type FormState, text } from "@/forms/form-state";
import { sentJson } from "@/forms/sent-json";
import { currentMember } from "@/server/ctx";
import { saveSections } from "@/server/sections";

/** Far more than all sections with the longest names. */
const MAX_LENGTH = 10_000;

/** `saveSections` checks what the names and the order are worth. */
const sent = sentJson(MAX_LENGTH).pipe(z.array(z.object({ section: z.enum(SECTIONS), label: z.string().nullable() })));

/** Sends `sections` in their new order, and `seen` as they were before. */
export async function saveSectionsAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await currentMember();
  // Not to the login at once, or the new order would be gone.
  if (!ctx) return { error: "signedOut" };
  const state = await answer(async () => {
    await saveSections(ctx, sent.parse(text(form, "sections")), sent.parse(text(form, "seen")));
    // The names stand in the layout around every page.
    refresh();
    return { success: "saved" };
  });
  return afterConflict(state);
}
