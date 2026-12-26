import { unstable_rethrow, useRouter } from "next/navigation";
import type { FormAction, FormState } from "./form-state";

/** After that, somebody in front of a phone thinks that nothing happens any more. */
export const PATIENCE_MS = 10_000;

/**
 * Runs a server action with the given fields, and waits for its answer for ten seconds at most. What was typed
 * must not be lost because there is no connection, so a failure is an answer too. Without a clear one, it is
 * "unconfirmed", as the change can be stored. "leaving" is somebody who is on the way to the login.
 *
 * Not as an action of React: that would stay pending as long as the router waits for an answer that never comes.
 */
export function useTimedAction() {
  const router = useRouter();
  return async <S extends FormState>(action: FormAction<S>, fields: Record<string, string>): Promise<S | FormState | "leaving"> => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    const answer = await inTime(action({} as S, form));
    if (answer === "leaving") return answer;
    if (answer !== "late") return answer.error === "unavailable" ? { ...answer, error: "unconfirmed" } : answer;
    // Going to where we are takes the place of what the router is waiting for, or everything else would wait too.
    router.replace(`${location.pathname}${location.search}`, { scroll: false });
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
