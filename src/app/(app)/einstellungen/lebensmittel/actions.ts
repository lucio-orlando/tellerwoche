"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { afterConflict } from "@/forms/after-conflict";
import { answer, type FormState, text } from "@/forms/form-state";
import { readFood } from "@/forms/read-food";
import { currentMember } from "@/server/ctx";
import { changeOwnFood, removeOwnFood } from "@/server/own-foods";

const sentNumber = z.string().max(20).transform(Number);

/** Sends the `version` that was on the screen. `changeOwnFood` checks the rest. */
export async function changeOwnFoodAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await currentMember();
  // Not to the login at once, or what is typed would be gone.
  if (!ctx) return { error: "signedOut" };
  const state = await answer(async () => {
    const { food, question } = readFood(form);
    if (question) return { error: question };
    await changeOwnFood(ctx, { id: text(form, "id"), version: sentNumber.parse(text(form, "version")), ...food });
    refresh();
    return { success: "saved" };
  });
  return afterConflict(state);
}

export async function removeOwnFoodAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await currentMember();
  if (!ctx) return { error: "signedOut" };
  const state = await answer<FormState>(async () => {
    await removeOwnFood(ctx, text(form, "id"));
    refresh();
    return { success: "saved" };
  });
  // The sheet did not know that yet. With a fresh page, it says so as well.
  if (state.error === "foodInUse") refresh();
  return state;
}
