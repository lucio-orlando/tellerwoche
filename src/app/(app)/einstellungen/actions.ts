"use server";

import { refresh } from "next/cache";
import { answer, type FormState, text } from "@/forms/form-state";
import { wholeNumber } from "@/forms/typed-number";
import { nameInput } from "@/server/credentials";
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
  const values = typedGoals(form);
  return answer(async () => {
    await saveGoals(ctx, text(form, "personId"), numbersOf(values));
    refresh();
    return { success: "saved", values };
  }, values);
}

/** Both at once, for somebody without a login. */
export async function savePersonAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const id = text(form, "personId");
  const goals = typedGoals(form);
  const values = { name: text(form, "name").trim(), ...goals };
  return answer(async () => {
    const name = nameInput.parse(values.name);
    // The goals first: somebody who has a login by now decides about them alone, and then the name stays as well.
    await saveGoals(ctx, id, numbersOf(goals));
    await savePerson(ctx, { id, name });
    refresh();
    return { success: "saved", values };
  }, values);
}

const typedGoals = (form: FormData) => ({
  kcal: text(form, "kcal"),
  protein: text(form, "protein"),
  fat: text(form, "fat"),
  carbs: text(form, "carbs"),
});

const numbersOf = ({ kcal, protein, fat, carbs }: ReturnType<typeof typedGoals>) => ({
  kcal: wholeNumber(kcal),
  protein: wholeNumber(protein),
  fat: wholeNumber(fat),
  carbs: wholeNumber(carbs),
});

export async function setVisibilityAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await setGoalVisibility(ctx, text(form, "personId"), text(form, "visible") === "yes");
    refresh();
    return {};
  });
}
