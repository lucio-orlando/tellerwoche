import { PERSON_HEADER } from "@/app/api/shopping/person-header";
import type { ErrorCode } from "@/messages";
import type { ListView } from "@/server/shopping";
import { type ListServer, type SentAnswer, ServerProblem } from "./shopping-store";

const URL = "/api/shopping";
/** With weak reception, an answer can take some seconds. After this, it is lost more often than not. */
const PATIENCE_MS = 10_000;

/** The list as this person sees and changes it. If somebody else has signed in meanwhile, the server refuses. */
export function listServerFor(personId: string): ListServer {
  const headers = { [PERSON_HEADER]: personId };
  return {
    read: () => patiently(fetch(URL, { cache: "no-store", headers }).then(answerOf<ListView | null>)),
    send: (op) => {
      // Whoever closes the app right after a tick has still made it.
      const request = { method: "POST", body: JSON.stringify(op), headers: { ...headers, "Content-Type": "application/json" }, keepalive: true };
      return patiently(fetch(URL, request).then(answerOf<SentAnswer>));
    },
  };
}

/**
 * Gives up waiting, but not the request: it can still arrive, and its answer may bring the cookies of a renewed
 * session, without which the phone would be signed out later.
 */
function patiently<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("No answer in time")), PATIENCE_MS);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

async function answerOf<T>(response: Response): Promise<T> {
  if (response.ok) return response.json();
  if (response.status === 401) throw new ServerProblem("signedOut");
  if (response.status === 409) throw new ServerProblem("otherPerson");
  // Not from the app, but from a proxy in front of it that does not reach it.
  if (response.status > 500) throw new Error(String(response.status));
  const { error } = (await response.json()) as { error: ErrorCode };
  throw new ServerProblem(response.status === 500 ? "failed" : "refused", error);
}
