import { z } from "zod";
import { currentMember } from "@/server/ctx";
import { type PantryFood, searchPantry } from "@/server/pantry";

/** The database refuses the character NUL, which nobody can type. */
const query = z.object({ suche: z.string().max(200).regex(/^[^\0]*$/) });

/** Foods by their name, also those without any stock. A route, as the browser can give up on an old search. */
export async function GET(request: Request): Promise<Response> {
  const ctx = await currentMember();
  if (!ctx) return Response.json(null, { status: 401 });
  const wanted = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!wanted.success) return Response.json(null, { status: 400 });
  return Response.json((await searchPantry(ctx, wanted.data.suche)) satisfies PantryFood[]);
}
