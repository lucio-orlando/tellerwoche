import { errorCodeOf } from "@/forms/form-state";
import type { ErrorCode } from "@/messages";
import { currentMember, type MemberCtx } from "@/server/ctx";
import { getActiveList } from "@/server/shopping";
import { applyItemOp, type ItemOp } from "@/server/shopping-ops";
import { PERSON_HEADER } from "./person-header";

/** The IDs of the longest row fit in twice. */
const MAX_BYTES = 50_000;

/** The active list, or null. A route, as phones in the shop ask for it every few seconds. */
export async function GET(request: Request): Promise<Response> {
  const ctx = await askingMember(request);
  if (ctx instanceof Response) return ctx;
  return Response.json(await getActiveList(ctx));
}

/** One change, and the list after it, which saves a second request. Asking again with the same `opId` is safe. */
export async function POST(request: Request): Promise<Response> {
  const ctx = await askingMember(request);
  if (ctx instanceof Response) return ctx;
  const length = request.headers.get("content-length");
  if (length === null || Number(length) > MAX_BYTES) return refusal("invalidInput", 413);
  const op = await request.json().catch(() => null);
  try {
    const answer = await applyItemOp(ctx, op as ItemOp);
    return Response.json({ ...answer, list: await getActiveList(ctx) });
  } catch (error) {
    const code = errorCodeOf(error);
    return refusal(code, code === "unavailable" ? 500 : 400);
  }
}

/** Ticks can wait for a while, and must not count as those of whoever has signed in meanwhile. */
async function askingMember(request: Request): Promise<MemberCtx | Response> {
  const ctx = await currentMember();
  if (!ctx) return Response.json(null, { status: 401 });
  return ctx.personId === request.headers.get(PERSON_HEADER) ? ctx : Response.json(null, { status: 409 });
}

const refusal = (error: ErrorCode, status: number) => Response.json({ error }, { status });
