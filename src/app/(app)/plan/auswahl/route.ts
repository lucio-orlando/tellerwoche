import { z } from "zod";
import { currentMember } from "@/server/ctx";
import { type LeftoverChoice, leftoversToPlan, type RecipeChoice, suggestRecipes } from "@/server/meal-choices";
import { PLANNED_DAYS } from "@/domain/meal";
import { dayWithin } from "@/server/meal-input";

export type Choices = { recipes: RecipeChoice[]; leftovers: LeftoverChoice[] };

/** The database refuses the character NUL, which nobody can type. */
const query = z.object({ tag: dayWithin(PLANNED_DAYS), suche: z.string().max(200).regex(/^[^\0]*$/).default("") });

/** What can be planned on a day. A route, as the browser can give up on an old search. */
export async function GET(request: Request): Promise<Response> {
  const ctx = await currentMember();
  if (!ctx) return Response.json(null, { status: 401 });
  const wanted = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!wanted.success) return Response.json(null, { status: 400 });
  const { tag: day, suche: search } = wanted.data;
  const [recipes, leftovers] = await Promise.all([suggestRecipes(ctx, search), leftoversToPlan(ctx, day)]);
  return Response.json({ recipes, leftovers } satisfies Choices);
}
