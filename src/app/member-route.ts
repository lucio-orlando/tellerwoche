import type { ErrorCode } from "@/messages";
import { PERSON_HEADER } from "@/person-header";
import { type MemberCtx, memberOfPage } from "@/server/ctx";

// What the routes for the pages of signed-in people have in common.

type Stranger = Extract<ErrorCode, "signedOut" | "otherPerson">;

/**
 * The person whose page asks, or the answer for everybody else. A tick or a scan can wait for a while, and must
 * not count as that of whoever has signed in meanwhile.
 */
export async function askingMember(request: Request, bodyFor: (error: Stranger) => object | null = () => null): Promise<MemberCtx | Response> {
  const member = await memberOfPage(request.headers.get(PERSON_HEADER));
  return typeof member === "string" ? Response.json(bodyFor(member), { status: member === "signedOut" ? 401 : 409 }) : member;
}

/** What was sent, or null if it is no JSON. Undefined if it is longer than that or does not say how long it is, for a 413. */
export async function readBody(request: Request, maxBytes: number): Promise<unknown> {
  const length = request.headers.get("content-length");
  if (length === null || Number(length) > maxBytes) return undefined;
  return request.json().catch(() => null);
}

/** For an error from `errorCodeOf`. */
export const statusOf = (code: ErrorCode): number => (code === "unavailable" ? 500 : code === "notFound" ? 404 : 400);
