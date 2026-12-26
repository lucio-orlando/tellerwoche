"use server";

import { redirect, RedirectType } from "next/navigation";
import { answer, type FormState, text } from "@/forms/form-state";
import { requireMember } from "@/server/ctx";
import { type Answer, answerQuickCheck } from "@/server/quick-check";
import { changeRange, createList } from "@/server/shopping";

export async function changeRangeAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await changeRange(ctx, { endDate: text(form, "endDate") });
    return {};
  });
}

/** `grams` is missing where the answer has no amount. */
export async function answerQuestionAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    const kind = text(form, "kind") as Answer["kind"];
    const grams = form.has("grams") ? Number(text(form, "grams")) : null;
    await answerQuickCheck(ctx, text(form, "foodId"), (kind === "some" && grams === null ? { kind } : { kind, grams }) as Answer);
    return {};
  });
}

/** Asking twice is harmless, as only the list that the person saw is replaced. */
export async function createListAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const state = await answer(async () => {
    await createList(ctx, {
      endDate: text(form, "endDate"), carryOver: text(form, "carryOver") === "yes", replaces: text(form, "replaces") || null,
    });
    return {};
  });
  // Going back leads to where somebody came from, and not to the questions for this list.
  return "error" in state && state.error ? state : redirect("/einkauf", RedirectType.replace);
}
