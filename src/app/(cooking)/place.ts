import { z } from "zod";

// Where somebody is while cooking: 0 for the ingredients, then the steps from 1 on, and last dishing up.

export const lastPlace = (steps: number): number => steps + 1;

/** The address of a place. It only counts when the page is loaded again, as phones drop pages in the background. */
export function addressOf({ place, steps, servings }: { place: number; steps: number; servings?: number }): string {
  const query = new URLSearchParams();
  if (place > 0) query.set("schritt", place === lastPlace(steps) ? "anrichten" : String(place));
  if (servings !== undefined) query.set("portionen", String(servings));
  return query.size > 0 ? `?${query}` : "";
}

export const MAX_SERVINGS = 999;
const number = z.string().regex(/^\d{1,3}$/).transform(Number);
const query = z.object({
  schritt: z.union([z.literal("anrichten"), number]).optional().catch(undefined),
  portionen: number.pipe(z.int().min(1).max(MAX_SERVINGS)).optional().catch(undefined),
});

/** Reads an address. The recipe may have fewer steps by now. */
export function startOf(params: unknown, steps: number): { place: number; servings: number | undefined } {
  const { schritt = 0, portionen: servings } = query.parse(params);
  return { place: schritt === "anrichten" ? lastPlace(steps) : Math.min(schritt, steps), servings };
}
