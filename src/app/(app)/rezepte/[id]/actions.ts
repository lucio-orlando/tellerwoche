"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { afterConflict } from "@/forms/after-conflict";
import { answer, type FormState, text } from "@/forms/form-state";
import { wholeNumber } from "@/forms/typed-number";
import { currentMember, requireMember } from "@/server/ctx";
import { archiveRecipe, restoreRecipe, saveRecipe } from "@/server/recipes";
import { translateSoon } from "@/server/translation-queue";

export async function saveRecipeAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await currentMember();
  const values = { title: text(form, "title"), servings: text(form, "servings"), steps: text(form, "steps") };
  // Without the login in between, as that would lose what was typed.
  if (!ctx) return { error: "signedOut", values };
  const id = text(form, "recipeId");
  const state = await answer<FormState>(async () => {
    const recipe = { title: values.title, servings: wholeNumber(values.servings), steps: values.steps.split("\n") };
    await saveRecipe(ctx, { ...recipe, id, version: Number(text(form, "version")) });
    return {};
  }, values);
  if (state.error) return afterConflict(state);
  translateSoon(ctx, id);
  redirect(`/rezepte/${id}?done=recipeSaved`);
}

export async function archiveAction(_previous: FormState, form: FormData): Promise<FormState> {
  return setArchived(form, archiveRecipe);
}

export async function restoreAction(_previous: FormState, form: FormData): Promise<FormState> {
  return setArchived(form, restoreRecipe);
}

async function setArchived(form: FormData, change: typeof archiveRecipe): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await change(ctx, text(form, "recipeId"));
    refresh();
    return {};
  });
}
