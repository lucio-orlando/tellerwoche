"use server";

import { redirect } from "next/navigation";
import { answer, type FormState, text } from "@/forms/form-state";
import { requireMember } from "@/server/ctx";
import { setGoalVisibility } from "@/server/people";

export async function chooseVisibilityAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const choice = text(form, "visible");
  if (choice !== "yes" && choice !== "no") return { error: "choiceNeeded" };
  const result = await answer<FormState>(
    async () => {
      await setGoalVisibility(ctx, ctx.personId, choice === "yes");
      return {};
    },
    { visible: choice },
  );
  if (result.error) return result;
  redirect("/");
}
