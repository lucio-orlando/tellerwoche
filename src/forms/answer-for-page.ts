import { redirect } from "next/navigation";
import { type MemberCtx, memberOfPage } from "@/server/ctx";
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
  const ctx = await memberOfPage(text(form, "person"));
  if (ctx === "signedOut") redirect("/login");
  if (ctx === "otherPerson") return { error: ctx, values };
  return answer(() => work(ctx), values);
}
