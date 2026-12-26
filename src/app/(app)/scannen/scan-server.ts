import type { Refusal } from "@/app/api/scan/handle";
import { patiently } from "@/client/patiently";
import { PERSON_HEADER } from "@/person-header";
import type { ScanError, ScanServer } from "./scan-store";

type Failed = { error: ScanError; code?: Refusal["error"]; fields?: string[] };

/** Scans for this person. If somebody else has signed in meanwhile, the server refuses. Failures are answers too. */
export function scanServerFor(personId: string): ScanServer {
  async function ask<T extends object>(method: string, path: string, body?: object): Promise<T | Failed> {
    const headers = { [PERSON_HEADER]: personId, "Content-Type": "application/json" };
    try {
      // Whoever closes the app right after a scan has still scanned.
      const sent = fetch(`/api/scan${path}`, { method, headers, body: body && JSON.stringify(body), keepalive: true });
      return await patiently(sent.then(answerOf<T>));
    } catch {
      return { error: "unconfirmed" };
    }
  }
  return {
    scan: (opId, barcode) => ask("POST", "", { opId, barcode }),
    link: (opId, link) => ask("PUT", `/${opId}`, link),
    takeBack: (opId, foodId) => ask("DELETE", `/${opId}${foodId ? `?food=${foodId}` : ""}`),
  };
}

async function answerOf<T>(response: Response): Promise<T | Failed> {
  if (response.ok) return response.json();
  if (response.status === 401) return { error: "signedOut" };
  if (response.status === 409) return { error: "otherPerson" };
  // It can have failed after the package was booked.
  if (response.status >= 500) return { error: "unconfirmed" };
  const { error: code, fields } = (await response.json()) as Refusal;
  return { error: code === "conflict" || code === "notFound" ? code : "refused", code, fields };
}
