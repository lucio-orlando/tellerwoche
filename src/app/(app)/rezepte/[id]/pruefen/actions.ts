"use server";

import { refresh } from "next/cache";
import { SECTIONS } from "@/domain/food";
import { readAmount } from "@/domain/ingredient-line";
import { UNITS } from "@/domain/units";
import { questionOf, sureOf } from "@/forms/food-values";
import { afterConflict } from "@/forms/after-conflict";
import { answer, errorCodeOf, type FormState, text } from "@/forms/form-state";
import { decimalNumber, wholeNumber } from "@/forms/typed-number";
import { amountText, writeAmount } from "@/i18n/amount";
import type { ErrorCode } from "@/messages";
import { type MemberCtx, requireMember } from "@/server/ctx";
import { NotFoundError, UnusualWeightError } from "@/server/errors";
import { createFood, getFoods } from "@/server/foods";
import { getI18n } from "@/server/i18n";
import { retrySplit } from "@/server/import/import-recipe";
import { aiProblemOf } from "@/server/import/resolve-lines";
import {
  getRecipe, type IngredientInput, type IngredientStatus, type IngredientView, removeIngredient, saveIngredient, saveRecipe,
} from "@/server/recipes";
import { aiFacts } from "../../ai-facts";
import { type FoodOption, toOption } from "../../food-option";
import { gramsText } from "../../line-text";

const NO_AI = { off: "aiOff", failed: "aiFailed", day: "aiDay", month: "aiMonth" } as const;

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
      isWeightSure: text(form, "isWeightSure") === "yes",
      status: "ok",
    };
  });
}

/** An answer with one tap: the suggestion is right, there is no amount, or it does not count. */
export async function answerIngredientAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const state = await changeLine(ctx, form, ({ originalLine, quantity, unit, foodId }) => ({
    originalLine,
    quantity,
    unit,
    foodId: text(form, "foodId") || foodId,
    status: text(form, "status") as IngredientStatus,
  }));
  return withoutInput(state);
}

/** `version` is the one on the screen. If the line was changed since, nothing is saved. */
async function changeLine(ctx: MemberCtx, form: FormData, change: (line: IngredientView) => IngredientInput) {
  const recipeId = text(form, "recipeId");
  const state = await answer<FormState>(async () => {
    const { ingredients } = await getRecipe(ctx, recipeId);
    const line = ingredients.find(({ id }) => id === text(form, "id"));
    if (!line) throw new NotFoundError();
    try {
      await saveIngredient(ctx, recipeId, { ...change(line), id: line.id, version: Number(text(form, "version")) });
    } catch (error) {
      if (error instanceof UnusualWeightError) return askAboutWeight(error);
      throw error;
    }
    refresh();
    return {};
  });
  return afterConflict(state);
}

async function askAboutWeight({ unit, grams }: UnusualWeightError): Promise<FormState> {
  const i18n = await getI18n();
  const facts = { unit: amountText({ min: 1, max: 1 }, unit, i18n), weight: gramsText(grams, i18n) };
  return { error: "unusualWeight", fields: ["grams"], facts };
}

/** After a tap, nothing was typed that could still apply. */
const withoutInput = (state: FormState): FormState =>
  state.error === "conflict" ? { ...state, error: "changedMeanwhile" } : state;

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
  return withoutInput(afterConflict(state));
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
    const { error } = questionOf(per100g);
    if (error && text(form, "sure") !== sureOf(values)) return { error, values };
    const section = SECTIONS.find((known) => known === values.section) ?? "sonstiges";
    const id = await createFood(ctx, { name: values.name, section, per100g });
    return { food: toOption((await getFoods(ctx, [id])).get(id)!) };
  }, values);
}
