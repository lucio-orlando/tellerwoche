import { patiently } from "@/client/patiently";
import type { ErrorCode } from "@/messages";
import { PERSON_HEADER } from "@/person-header";
import type { ListView } from "@/server/shopping";
import { type ListServer, type SentAnswer, ServerProblem } from "./shopping-store";

const URL = "/api/shopping";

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

async function answerOf<T>(response: Response): Promise<T> {
  if (response.ok) return response.json();
  if (response.status === 401) throw new ServerProblem("signedOut");
  if (response.status === 409) throw new ServerProblem("otherPerson");
  // Not from the app, but from a proxy in front of it that does not reach it.
  if (response.status > 500) throw new Error(String(response.status));
  const { error } = (await response.json()) as { error: ErrorCode };
  throw new ServerProblem(response.status === 500 ? "failed" : "refused", error);
}
