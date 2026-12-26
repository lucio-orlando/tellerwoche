"use server";

import { refresh } from "next/cache";
import { afterConflict } from "@/forms/after-conflict";
import { answer, type FormState, text } from "@/forms/form-state";
import { type MemberCtx, requireMember } from "@/server/ctx";
import { deleteAllWeights, setWeight } from "@/server/weights";

/** `before` is what stood there until now, or null if there was nothing. */
export type WeightState = FormState & { before?: number | null };

/** How a form says that there is no weight on a day. An empty field would be a mistake. */
const NONE = "none";
const gramsIn = (field: string) => (field === NONE ? null : Number(field));

/** Sends `day` and `weight`, in grams or "none", and to take a change back also `seen`, see `setWeight`. */
export async function setWeightAction(_previous: WeightState, form: FormData): Promise<WeightState> {
  const change = { day: text(form, "day"), weight: gramsIn(text(form, "weight")), seen: form.has("seen") ? gramsIn(text(form, "seen")) : undefined };
  return afterConflict(await asPersonOfPage<WeightState>(form, async (ctx) => ({ before: await setWeight(ctx, change) })));
}

export async function deleteAllWeightsAction(_previous: FormState, form: FormData): Promise<FormState> {
  return asPersonOfPage(form, async (ctx) => {
    await deleteAllWeights(ctx);
    return { success: "weightsDeleted" };
  });
}

/**
 * Every form sends for whom its page was made, as `person`. Somebody else can have signed in since, in another
 * tab, and would find the weight among their own.
 */
async function asPersonOfPage<S extends FormState>(form: FormData, work: (ctx: MemberCtx) => Promise<S>): Promise<S | FormState> {
  const ctx = await requireMember();
  if (ctx.personId !== text(form, "person")) return { error: "otherPerson" };
  return answer<S>(async () => {
    const state = await work(ctx);
    refresh();
    return state;
  });
}
