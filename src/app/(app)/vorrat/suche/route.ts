import { z } from "zod";
import { PERSON_HEADER } from "@/person-header";
import { memberOfPage } from "@/server/ctx";
import { searchText } from "@/server/input";
import { type PantryFood, searchPantry } from "@/server/pantry";

const query = z.object({ suche: searchText });

/** Foods by their name, also those without any stock. A route, as an old search must not hold up the next one. */
export async function GET(request: Request): Promise<Response> {
  const ctx = await memberOfPage(request.headers.get(PERSON_HEADER));
  if (typeof ctx === "string") return Response.json(null, { status: ctx === "signedOut" ? 401 : 409 });
  const wanted = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!wanted.success) return Response.json(null, { status: 400 });
  return Response.json((await searchPantry(ctx, wanted.data.suche)) satisfies PantryFood[]);
}
