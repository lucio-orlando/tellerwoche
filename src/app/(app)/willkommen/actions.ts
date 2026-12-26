"use server";

import { redirect } from "next/navigation";
import { answerForPage } from "@/forms/answer-for-page";
import { type FormState, text } from "@/forms/form-state";
import { setGoalVisibility } from "@/server/people";

export async function chooseVisibilityAction(_previous: FormState, form: FormData): Promise<FormState> {
  const visible = text(form, "visible");
  const result = await answerForPage<FormState>(
    form,
    async (ctx) => {
      if (visible !== "yes" && visible !== "no") return { error: "choiceNeeded" };
      await setGoalVisibility(ctx, ctx.personId, visible === "yes");
      return {};
    },
    { visible },
  );
  if (result.error) return result;
  redirect("/");
}
