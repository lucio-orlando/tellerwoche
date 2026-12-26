"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { startOfNextMonth } from "@/domain/dates";
import { SECTIONS } from "@/domain/food";
import { readAmount } from "@/domain/ingredient-line";
import { UNITS } from "@/domain/units";
import { answer, decimalNumber, errorCodeOf, type FormState, text, wholeNumber } from "@/forms/form-state";
import { writeAmount } from "@/i18n/amount";
import { formatDate } from "@/i18n/format";
import type { ErrorCode } from "@/messages";
import { type MemberCtx, requireMember } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { createFood, getFoods } from "@/server/foods";
import { getI18n } from "@/server/i18n";
import {
  type FailReason, importFromText, importFromUrl, type ImportResult, retrySplit, writeRecipe,
} from "@/server/import/import-recipe";
import { type AiProblem, aiProblemOf } from "@/server/import/resolve-lines";
import {
  archiveRecipe, getRecipe, type IngredientInput, type IngredientStatus, type IngredientView, removeIngredient,
  restoreRecipe, saveIngredient, saveRecipe,
} from "@/server/recipes";
import { type FoodOption, toOption } from "./food-option";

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
const NO_AI = { off: "aiOff", failed: "aiFailed", day: "aiDay", month: "aiMonth" } as const;

export async function importLinkAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const values = { link: text(form, "link").trim() };
  return showRecipe(await attempt(() => importFromUrl(ctx, values.link)), values, (failed, ai) =>
    failed === "ai_unavailable" ? PAGE_NEEDS_AI[ai ?? "failed"] : LINK_ERRORS[failed],
  );
}

export async function importTextAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const { t } = await getI18n();
  const values = { text: text(form, "text") };
  const source = { link: text(form, "link"), untitled: t.newRecipe.untitled };
  return showRecipe(await attempt(() => importFromText(ctx, values.text, source)), values, (failed) =>
    failed === "no_recipe" ? "textNoRecipe" : LINK_ERRORS[failed as "busy"],
  );
}

export async function writeRecipeAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const values = {
    title: text(form, "title"),
    servings: text(form, "servings"),
    ingredientLines: text(form, "ingredientLines"),
    steps: text(form, "steps"),
  };
  const recipe = {
    title: values.title,
    servings: wholeNumber(values.servings),
    ingredientLines: values.ingredientLines.split("\n"),
    steps: values.steps.split("\n"),
  };
  return showRecipe(await attempt(() => writeRecipe(ctx, recipe)), values, (failed) => LINK_ERRORS[failed as "busy"]);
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
  attempt: Attempt,
  values: Record<string, string>,
  errorOf: (failed: FailReason, ai?: AiProblem) => ErrorCode,
): Promise<FormState> {
  if ("problem" in attempt) return { ...attempt.problem, values };
  const { result } = attempt;
  if ("failed" in result) return { error: errorOf(result.failed, result.ai), facts: await aiFacts(), values };
  const query = new URLSearchParams({ ...(result.ai && { ai: result.ai }), ...(result.isCut && { cut: "1" }) });
  redirect(`/rezepte/${result.recipeId}/pruefen${query.size > 0 ? `?${query}` : ""}`);
}

/** When the AI is back at the latest, once the budget of the month is used up. */
async function aiFacts() {
  const { locale } = await getI18n();
  return { date: formatDate(startOfNextMonth(new Date()), locale, { day: "numeric", month: "long" }) };
}

/** For another go at the lines that nobody has read yet. */
export async function retrySplitAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  try {
    await retrySplit(ctx, text(form, "recipeId"));
    refresh();
    return {};
  } catch (error) {
    refresh();
    return { error: aiErrorOf(error), facts: await aiFacts() };
  }
}

function aiErrorOf(error: unknown): ErrorCode {
  try {
    return NO_AI[aiProblemOf(error)];
  } catch {
    return errorCodeOf(error);
  }
}

export async function saveRecipeAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const values = { title: text(form, "title"), servings: text(form, "servings"), steps: text(form, "steps") };
  const id = text(form, "recipeId");
  const state = await answer<FormState>(async () => {
    const recipe = { title: values.title, servings: wholeNumber(values.servings), steps: values.steps.split("\n") };
    await saveRecipe(ctx, { ...recipe, id, version: Number(text(form, "version")) });
    return {};
  }, values);
  if (!state.error) redirect(`/rezepte/${id}?done=recipeSaved`);
  return afterConflict(state);
}

/** Only the servings, which the review asks for first. */
export async function saveServingsAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const values = { servings: text(form, "servings") };
  const state = await answer<FormState>(async () => {
    const { id, title, steps } = await getRecipe(ctx, text(form, "recipeId"));
    // An empty field is no answer here.
    const servings = wholeNumber(values.servings) ?? Number.NaN;
    await saveRecipe(ctx, { id, title, steps, servings, version: Number(text(form, "version")) });
    refresh();
    return {};
  }, values);
  return afterConflict(state);
}

/** What somebody filled in for a line. */
export async function saveIngredientAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const { locale } = await getI18n();
  const foodId = text(form, "foodId");
  if (!foodId) return { error: "foodMissing" };
  return changeLine(ctx, form, (line) => {
    const typed = text(form, "quantity");
    // An amount that nobody touched stays exact, and is not read back from its rounded text.
    const quantity = typed === writeAmount(line.quantity, locale) ? line.quantity : readAmount(typed);
    return {
      originalLine: text(form, "originalLine") || line.originalLine,
      // What makes no sense is refused by the check, like any other wrong amount.
      quantity: quantity === undefined ? { min: Number.NaN, max: Number.NaN } : quantity,
      unit: UNITS.find((unit) => unit === text(form, "unit")) ?? null,
      foodId,
      grams: decimalNumber(text(form, "grams")),
      status: "ok",
    };
  });
}

/** An answer with one tap: the suggestion is right, there is no amount, or it does not count. */
export async function answerIngredientAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return changeLine(ctx, form, ({ originalLine, quantity, unit, foodId }) => ({
    originalLine,
    quantity,
    unit,
    foodId: text(form, "foodId") || foodId,
    status: text(form, "status") as IngredientStatus,
  }));
}

/** `version` is the one on the screen. If the line was changed since, nothing is saved. */
async function changeLine(ctx: MemberCtx, form: FormData, change: (line: IngredientView) => IngredientInput) {
  const recipeId = text(form, "recipeId");
  const state = await answer<FormState>(async () => {
    const { ingredients } = await getRecipe(ctx, recipeId);
    const line = ingredients.find(({ id }) => id === text(form, "id"));
    if (!line) throw new NotFoundError();
    await saveIngredient(ctx, recipeId, { ...change(line), id: line.id, version: Number(text(form, "version")) });
    refresh();
    return {};
  });
  return afterConflict(state);
}

export type AddedState = FormState & { id?: string };

/** Adds a line as it is written. It is then sorted like all others. */
export async function addIngredientAction(_previous: AddedState, form: FormData): Promise<AddedState> {
  const ctx = await requireMember();
  const values = { originalLine: text(form, "originalLine") };
  return answer<AddedState>(async () => {
    const open = { quantity: null, unit: null, foodId: null, status: "unresolved" } as const;
    const id = await saveIngredient(ctx, text(form, "recipeId"), { ...values, ...open });
    refresh();
    return { id };
  }, values);
}

export async function removeIngredientAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const state = await answer<FormState>(async () => {
    const line = { id: text(form, "id"), version: Number(text(form, "version")) };
    await removeIngredient(ctx, text(form, "recipeId"), line);
    refresh();
    return {};
  });
  return afterConflict(state);
}

/** Shows what is stored now, so that saving again is a decision. */
function afterConflict(state: FormState): FormState {
  if (state.error === "conflict") refresh();
  return state;
}

export type OwnFoodState = FormState & { food?: FoodOption };

export async function createFoodAction(_previous: OwnFoodState, form: FormData): Promise<OwnFoodState> {
  const ctx = await requireMember();
  const names = ["name", "section", "kcal", "protein", "fat", "carbs"] as const;
  const values = Object.fromEntries(names.map((name) => [name, text(form, name)])) as Record<(typeof names)[number], string>;
  return answer<OwnFoodState>(async () => {
    // An empty field is not known, which must not count as 0.
    const amount = (name: "kcal" | "protein" | "fat" | "carbs") => decimalNumber(values[name]) ?? Number.NaN;
    const per100g = { kcal: amount("kcal"), protein: amount("protein"), fat: amount("fat"), carbs: amount("carbs") };
    const isEmpty = Object.values(per100g).every((value) => value === 0);
    if (isEmpty && text(form, "isEmpty") !== "yes") return { error: "zeroNutrients", values };
    const section = SECTIONS.find((known) => known === values.section) ?? "sonstiges";
    const id = await createFood(ctx, { name: values.name, section, per100g });
    return { food: toOption((await getFoods(ctx, [id])).get(id)!) };
  }, values);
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
