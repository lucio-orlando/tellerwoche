"use server";

import { refresh } from "next/cache";
import { answer, type FormState, text } from "@/forms/form-state";
import { wholeNumber } from "@/forms/typed-number";
import { requireMember } from "@/server/ctx";
import { saveGoals, savePerson, setGoalVisibility } from "@/server/people";

// For one's own pages and for those of people without a login. src/server/people.ts decides who may.

export async function saveNameAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const values = { name: text(form, "name").trim() };
  return answer(async () => {
    await savePerson(ctx, { ...values, id: text(form, "personId") });
    refresh();
    return { success: "saved", values };
  }, values);
}

export async function saveGoalsAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const values = {
    kcal: text(form, "kcal"),
    protein: text(form, "protein"),
    fat: text(form, "fat"),
    carbs: text(form, "carbs"),
  };
  return answer(async () => {
    await saveGoals(ctx, text(form, "personId"), {
      kcal: wholeNumber(values.kcal),
      protein: wholeNumber(values.protein),
      fat: wholeNumber(values.fat),
      carbs: wholeNumber(values.carbs),
    });
    refresh();
    return { success: "saved", values };
  }, values);
}

export async function setVisibilityAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await setGoalVisibility(ctx, text(form, "personId"), text(form, "visible") === "yes");
    refresh();
    return {};
  });
}
