import { z } from "zod";
import { idInput } from "@/server/ids";
import { getPantryFood } from "@/server/pantry";
import { type LinkInput, linkProduct } from "@/server/products";
import { scansNow, takeBackScan } from "@/server/purchases";
import { handle, withStock } from "../handle";

type Context = { params: Promise<{ id: string }> };

/** Two long names and a few numbers fit in several times. */
const MAX_BYTES = 3000;
const linkBody = z.record(z.string(), z.unknown());

/**
 * What is in the package of this scan, which is then booked. Routes and no server actions, as those run one after
 * the other: one without an answer would hold up all the others and the way to the next page.
 */
export const PUT = (request: Request, { params }: Context): Promise<Response> =>
  handle(request, MAX_BYTES, async (ctx, body) => {
    const input = { ...linkBody.parse(body), opId: (await params).id } as LinkInput;
    return withStock(ctx, await linkProduct(ctx, input));
  });

const query = z.object({ food: idInput.optional() });

/** Takes the package back. With `food`, the answer brings the stock that results, and whether the list is open again. */
export const DELETE = (request: Request, { params }: Context): Promise<Response> =>
  handle(request, null, async (ctx) => {
    const { food } = query.parse(Object.fromEntries(new URL(request.url).searchParams));
    await takeBackScan(ctx, (await params).id);
    if (!food) return {};
    const { openFoods } = await scansNow(ctx, { opIds: [], foodIds: [food] });
    return { stock: await getPantryFood(ctx, food), openFoods };
  });
