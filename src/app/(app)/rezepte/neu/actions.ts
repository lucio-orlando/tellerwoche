"use server";

import { redirect } from "next/navigation";
import { answer, type FormState, text } from "@/forms/form-state";
import { wholeNumber } from "@/forms/typed-number";
import type { ErrorCode } from "@/messages";
import { currentMember, type MemberCtx } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { type FailReason, importFromText, importFromUrl, type ImportResult, writeRecipe } from "@/server/import/import-recipe";
import type { AiProblem } from "@/server/import/resolve-lines";
import { translateSoon } from "@/server/translation-queue";
import { aiFacts } from "../ai-facts";

const LINK_ERRORS: Record<Exclude<FailReason, "ai_unavailable">, ErrorCode> = {
  blocked: "pageBlocked",
  timeout: "pageTimeout",
  not_found: "pageNotFound",
  no_recipe: "pageNoRecipe",
  unsafe_url: "pageUnsafe",
  too_large: "pageTooLarge",
  wrong_type: "pageWrongType",
  network: "pageNetwork",
  too_long: "textTooLong",
  busy: "importRunning",
  too_many: "importLimit",
};
const PAGE_NEEDS_AI = { off: "pageAiOff", failed: "pageAiFailed", day: "pageAiDay", month: "pageAiMonth" } as const;

// These forms hold what took long to write. So whoever is signed out gets it back instead of the login.

export async function importLinkAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await currentMember();
  const values = { link: text(form, "link").trim() };
  if (!ctx) return { error: "signedOut", values };
  return showRecipe(ctx, await attempt(() => importFromUrl(ctx, values.link, { newId: text(form, "newId") })), values, (failed, ai) =>
    failed === "ai_unavailable" ? PAGE_NEEDS_AI[ai ?? "failed"] : LINK_ERRORS[failed],
  );
}

export async function importTextAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await currentMember();
  const { t } = await getI18n();
  const values = { text: text(form, "text") };
  if (!ctx) return { error: "signedOut", values };
  const more = { link: text(form, "link"), untitled: t.newRecipe.untitled, newId: text(form, "newId") };
  return showRecipe(ctx, await attempt(() => importFromText(ctx, values.text, more)), values, (failed) =>
    failed === "no_recipe" ? "textNoRecipe" : LINK_ERRORS[failed as "busy"],
  );
}

export async function writeRecipeAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await currentMember();
  const values = {
    title: text(form, "title"),
    servings: text(form, "servings"),
    ingredientLines: text(form, "ingredientLines"),
    steps: text(form, "steps"),
  };
  if (!ctx) return { error: "signedOut", values };
  const recipe = {
    newId: text(form, "newId"),
    title: values.title,
    servings: wholeNumber(values.servings),
    ingredientLines: values.ingredientLines.split("\n"),
    steps: values.steps.split("\n"),
  };
  return showRecipe(ctx, await attempt(() => writeRecipe(ctx, recipe)), values, (failed) => LINK_ERRORS[failed as "busy"]);
}

type Attempt = { result: ImportResult } | { problem: FormState };

async function attempt(work: () => Promise<ImportResult>): Promise<Attempt> {
  let result: ImportResult | undefined;
  const problem = await answer<FormState>(async () => {
    result = await work();
    return {};
  });
  return result ? { result } : { problem };
}

/** Opens the review of a new recipe, or says why there is none. */
async function showRecipe(
  ctx: MemberCtx,
  attempt: Attempt,
  values: Record<string, string>,
  errorOf: (failed: FailReason, ai?: AiProblem) => ErrorCode,
): Promise<FormState> {
  if ("problem" in attempt) return { ...attempt.problem, values };
  const { result } = attempt;
  if ("failed" in result) return { error: errorOf(result.failed, result.ai), facts: await aiFacts(), values };
  translateSoon(ctx, result.recipeId, { isNew: true });
  const query = new URLSearchParams({ ...(result.ai && { ai: result.ai }), ...(result.isCut && { cut: "1" }) });
  redirect(`/rezepte/${result.recipeId}/pruefen${query.size > 0 ? `?${query}` : ""}`);
}
