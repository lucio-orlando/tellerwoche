import { unstable_rethrow, useRouter } from "next/navigation";
import { askServer } from "@/client/ask-server";
import { PATIENCE_MS } from "@/client/patiently";
import type { FormAction, FormState } from "./form-state";
import { freeRouter } from "./free-router";

/**
 * Runs a server action with the given fields, and waits for its answer for ten seconds at most. What was typed
 * must not be lost because there is no connection, so a failure is an answer too. Without a clear one, it is
 * "unconfirmed", as the change can be stored. "leaving" is somebody who is on the way to the login.
 *
 * Not as an action of React: that would stay pending as long as the router waits for an answer that never comes.
 */
export function useTimedAction() {
  const router = useRouter();
  /** Brings what is stored by now, but only if that works: otherwise, the page would be gone, with all that was typed. */
  const lookAgain = () => askServer("/api/session").then(({ ok }) => ok && router.refresh(), () => {});
  return async <S extends FormState>(action: FormAction<S>, fields: Record<string, string>): Promise<S | FormState | "leaving"> => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    const answer = await inTime(action({} as S, form));
    if (answer === "leaving") return answer;
    if (answer !== "late") return answer.error === "unavailable" ? { ...answer, error: "unconfirmed" } : answer;
    freeRouter();
    void lookAgain();
    return { error: "unconfirmed" };
  };
}

async function inTime<S extends FormState>(sent: Promise<S>): Promise<S | FormState | "late" | "leaving"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => (timer = setTimeout(resolve, PATIENCE_MS, "late")));
  try {
    return await Promise.race([sent, late]);
  } catch (error) {
    try {
      unstable_rethrow(error);
    } catch {
      return "leaving";
    }
    return { error: "unconfirmed" };
  } finally {
    clearTimeout(timer);
  }
}
