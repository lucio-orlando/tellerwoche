import { z } from "zod";
import { STOCK_STATES } from "@/domain/stock";
import { errorCodeOf } from "@/forms/form-state";
import type { ErrorCode } from "@/messages";
import { currentMember, type MemberCtx } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { idInput } from "@/server/ids";
import { checkAmount, getPantryFood, type PantryDetails } from "@/server/pantry";
import { recordChange } from "@/server/stock";
import type { Said, StockAnswer } from "../stock-store";

type Context = { params: Promise<{ id: string }> };

/** One food with its last changes, for the sheet that is open already. */
export async function GET(_request: Request, { params }: Context): Promise<Response> {
  const ctx = await currentMember();
  if (!ctx) return Response.json(null, { status: 401 });
  const id = idInput.safeParse((await params).id);
  if (!id.success) return Response.json(null, { status: 404 });
  try {
    return Response.json((await getPantryFood(ctx, id.data)) satisfies PantryDetails);
  } catch (error) {
    if (error instanceof NotFoundError) return Response.json(null, { status: 404 });
    throw error;
  }
}

/** Several times what the longest number takes. */
const MAX_BYTES = 200;
/** `checkAmount` knows which amounts there are. */
const saidInput = z.union([z.strictObject({ state: z.enum(STOCK_STATES) }), z.strictObject({ grams: z.number(), seen: z.number() })]);

/**
 * Says what is there of a food. A route, as the browser can give up on it. Server actions run one after the
 * other, so that one without an answer would hold up all others and the way to the next page.
 */
export async function PUT(request: Request, { params }: Context): Promise<Response> {
  const ctx = await currentMember();
  if (!ctx) return Response.json(null, { status: 401 });
  const length = request.headers.get("content-length");
  if (length === null || Number(length) > MAX_BYTES) return refusal("invalidInput", 413);
  const id = idInput.safeParse((await params).id);
  if (!id.success) return refusal("notFound", 404);
  const said = saidInput.safeParse(await request.json().catch(() => null));
  if (!said.success) return refusal("invalidInput", 400);
  try {
    const isSaved = await save(ctx, id.data, said.data);
    const details = await getPantryFood(ctx, id.data);
    if (isSaved) return answer({ details });
    const isOtherTracking = "grams" in said.data !== (details.tracking === "amount");
    return answer({ error: isOtherTracking ? "trackingChanged" : "stockChanged", details }, 409);
  } catch (error) {
    const code = errorCodeOf(error);
    return refusal(code, code === "notFound" ? 404 : code === "unavailable" ? 500 : 400);
  }
}

/** False if somebody else was faster. */
async function save(ctx: MemberCtx, foodId: string, said: Said): Promise<boolean> {
  try {
    if ("grams" in said) await checkAmount(ctx, { foodId, ...said });
    else await recordChange(ctx, { reason: "check", foodId, state: said.state });
    return true;
  } catch (error) {
    if (error instanceof ConflictError) return false;
    throw error;
  }
}

const answer = (body: StockAnswer, status = 200) => Response.json(body, { status });
const refusal = (error: ErrorCode, status: number) => answer({ error }, status);
