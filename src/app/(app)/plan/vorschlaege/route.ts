import { currentMember } from "@/server/ctx";
import { occasionInput, suggestFor } from "@/server/suggestions";

/** The table of the largest household fits in twice. */
const MAX_BYTES = 20_000;

/**
 * What stands out for a meal. It takes longer than the list of recipes, so it has a request of its own. That
 * changes nothing, but who eats how much belongs into no address, where a log would keep it.
 */
export async function POST(request: Request): Promise<Response> {
  const ctx = await currentMember();
  if (!ctx) return Response.json(null, { status: 401 });
  const length = request.headers.get("content-length");
  if (length === null || Number(length) > MAX_BYTES) return Response.json(null, { status: 413 });
  const occasion = occasionInput.safeParse(await request.json().catch(() => null));
  if (!occasion.success) return Response.json(null, { status: 400 });
  return Response.json(await suggestFor(ctx, occasion.data));
}
