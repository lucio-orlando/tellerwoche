import { z } from "zod";
import { MAX_SERVINGS, type Place } from "./place";

// Only for the server: Zod tries out `eval`, which the content policy of the pages reports.

const number = z.string().regex(/^\d{1,3}$/).transform(Number);
const query = z.object({
  schritt: z.union([z.literal("anrichten").transform(() => "end" as const), number]).optional().catch(undefined),
  portionen: number.pipe(z.int().min(1).max(MAX_SERVINGS)).optional().catch(undefined),
});

/** Reads what `addressOf` has written. */
export function startOf(params: unknown): { place: Place; servings: number | undefined } {
  const { schritt = 0, portionen: servings } = query.parse(params);
  return { place: schritt, servings };
}
