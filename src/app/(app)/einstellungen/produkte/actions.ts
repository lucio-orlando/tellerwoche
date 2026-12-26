"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { afterConflict } from "@/forms/after-conflict";
import { answer, type FormState, text } from "@/forms/form-state";
import { currentMember } from "@/server/ctx";
import { changeProduct } from "@/server/products";

const sentNumber = z.string().max(20).transform(Number);

/** Sends the `version` that was on the screen, and an empty `grams` if nobody knows the weight. `changeProduct` checks the rest. */
export async function changeProductAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await currentMember();
  // Not to the login at once, or what is typed would be gone.
  if (!ctx) return { error: "signedOut" };
  const state = await answer(async () => {
    const grams = text(form, "grams");
    await changeProduct(ctx, {
      id: text(form, "id"),
      version: sentNumber.parse(text(form, "version")),
      name: text(form, "name"),
      grams: grams === "" ? null : sentNumber.parse(grams),
      foodId: text(form, "food"),
    });
    refresh();
    return { success: "saved" };
  });
  return afterConflict(state);
}
