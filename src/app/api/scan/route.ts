import { handleScan } from "@/server/products";
import { handle, withStock } from "./handle";

/** An ID and a barcode fit in several times. */
const MAX_BYTES = 500;

/** One scanned package. Asking again with the same `opId` is safe. */
export const POST = (request: Request): Promise<Response> =>
  handle(request, MAX_BYTES, async (ctx, scan) => withStock(ctx, await handleScan(ctx, scan as Parameters<typeof handleScan>[1])));
