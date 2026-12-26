import { getPantryFood, type PantryDetails } from "@/server/pantry";
import { scansNow } from "@/server/purchases";
import { handle } from "../handle";

/** Room for twice 500 IDs. */
const MAX_BYTES = 40_000;

/** `stocks` are those of the foods whose packages were taken back, which the screen does not know yet. */
export type ScansAnswer = { counting: string[]; openFoods: string[]; stocks: PantryDetails[] };

/** Which of these packages still count, and which of these foods are open on the list. The IDs would not fit into an address. */
export const POST = (request: Request): Promise<Response> =>
  handle(request, MAX_BYTES, async (ctx, asked): Promise<ScansAnswer> => {
    const { counting, changedFoods, openFoods } = await scansNow(ctx, asked as Parameters<typeof scansNow>[1]);
    const stocks: PantryDetails[] = [];
    // One after the other, as each takes a connection of its own.
    for (const foodId of changedFoods) stocks.push(await getPantryFood(ctx, foodId));
    return { counting, openFoods, stocks };
  });
