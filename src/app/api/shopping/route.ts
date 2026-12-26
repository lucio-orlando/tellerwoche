import { askingMember, readBody, statusOf } from "@/app/member-route";
import { errorCodeOf } from "@/forms/form-state";
import type { ErrorCode } from "@/messages";
import { getActiveList } from "@/server/shopping";
import { applyItemOp, type ItemOp } from "@/server/shopping-ops";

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
  const op = await readBody(request, MAX_BYTES);
  if (op === undefined) return refusal("invalidInput", 413);
  try {
    const answer = await applyItemOp(ctx, op as ItemOp);
    return Response.json({ ...answer, list: await getActiveList(ctx) });
  } catch (error) {
    const code = errorCodeOf(error);
    return refusal(code, statusOf(code));
  }
}

const refusal = (error: ErrorCode, status: number) => Response.json({ error }, { status });
