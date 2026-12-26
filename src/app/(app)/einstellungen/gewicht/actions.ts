"use server";

import { refresh } from "next/cache";
import { todayInZurich } from "@/domain/dates";
import { afterConflict } from "@/forms/after-conflict";
import { answer, type FormState, text } from "@/forms/form-state";
import { type MemberCtx, memberOfPage } from "@/server/ctx";
import { deleteAllWeights, setWeight } from "@/server/weights";

/** `before` is what stood there until now, or null if there was nothing. */
export type WeightState = FormState & { before?: number | null };

/** How a form says that there is no weight on a day. An empty field would be a mistake. */
const NONE = "none";
const gramsIn = (field: string) => (field === NONE ? null : Number(field));

/**
 * Sends `day` as well as `weight` and `seen`, in grams or "none", see `setWeight`. `today` says that nobody has chosen
 * the day: on a page that was left open over midnight, it is not the day that is meant.
 */
export async function setWeightAction(_previous: WeightState, form: FormData): Promise<WeightState> {
  const wanted = { day: text(form, "day"), weight: gramsIn(text(form, "weight")), seen: gramsIn(text(form, "seen")) };
  const isOutdated = form.has("today") && wanted.day !== todayInZurich();
  const state = afterConflict(
    await change<WeightState>(form, async (ctx) => (isOutdated ? { error: "newDay" } : { before: await setWeight(ctx, wanted) })),
  );
  // Nobody else can have changed it, only the same person on another phone.
  return state.error === "conflict" ? { ...state, error: "weightChanged" } : state;
}

export async function deleteAllWeightsAction(_previous: FormState, form: FormData): Promise<FormState> {
  return change(form, async (ctx) => {
    await deleteAllWeights(ctx);
    return { success: "weightsDeleted" };
  });
}

/** Every form sends the person of the page as `person`. Somebody else would find the weight among their own. */
async function change<S extends FormState>(form: FormData, work: (ctx: MemberCtx) => Promise<S>): Promise<S | FormState> {
  const ctx = await memberOfPage(text(form, "person"));
  // Not to the login at once, or what is typed would be gone.
  if (typeof ctx === "string") return { error: ctx };
  return answer<S>(async () => {
    const state = await work(ctx);
    refresh();
    return state;
  });
}
