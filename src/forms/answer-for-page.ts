import { redirect } from "next/navigation";
import { entrance, loginOfPage, type MemberCtx, memberOfPage } from "@/server/ctx";
import { answer, type FormState, text } from "./form-state";

/**
 * Like `answer`, for what belongs to the member who is signed in or is noted under their name. Somebody else can have
 * signed in since the page of the form was made, and nothing must happen to them. The page stands in `PageOf`, which
 * sends `person`. Redirect after it, as with `answer`.
 */
export async function answerForPage<S extends FormState>(
  form: FormData,
  work: (ctx: MemberCtx) => Promise<S>,
  values?: FormState["values"],
): Promise<S | FormState> {
  return answerFor(await memberOfPage(text(form, "person")), work, values);
}

/** Like `answerForPage`, for what sets up the second step and so has to work without it. */
export async function answerForLogin<S extends FormState>(form: FormData, work: (ctx: MemberCtx) => Promise<S>): Promise<S | FormState> {
  return answerFor(await loginOfPage(text(form, "person")), work);
}

async function answerFor<S extends FormState>(
  ctx: Awaited<ReturnType<typeof memberOfPage>>,
  work: (ctx: MemberCtx) => Promise<S>,
  values?: FormState["values"],
): Promise<S | FormState> {
  if (ctx === "signedOut") redirect(await entrance());
  if (ctx === "otherPerson") return { error: ctx, values };
  return answer(() => work(ctx), values);
}
