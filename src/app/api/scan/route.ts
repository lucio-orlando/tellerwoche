import { errorCodeOf } from "@/forms/form-state";
import type { ErrorCode } from "@/messages";
import { currentMember } from "@/server/ctx";
import { handleScan } from "@/server/products";

/** An ID and a barcode fit in several times. */
const MAX_BYTES = 500;

/** One scanned package. Asking again with the same `opId` is safe. */
export async function POST(request: Request): Promise<Response> {
  const ctx = await currentMember();
  if (!ctx) return Response.json(null, { status: 401 });
  const length = request.headers.get("content-length");
  if (length === null || Number(length) > MAX_BYTES) return refusal("invalidInput", 413);
  const scan = await request.json().catch(() => null);
  try {
    return Response.json(await handleScan(ctx, scan));
  } catch (error) {
    const code = errorCodeOf(error);
    return refusal(code, code === "unavailable" ? 500 : 400);
  }
}

const refusal = (error: ErrorCode, status: number) => Response.json({ error }, { status });
