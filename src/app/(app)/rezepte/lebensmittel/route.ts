import { currentMember } from "@/server/ctx";
import { getFoods, searchFoods } from "@/server/foods";
import { toOption } from "../food-option";

const MAX_QUERY_LENGTH = 100;

/** The foods for what somebody types in the review. A route, as an old search must not hold up the next one. */
export async function GET(request: Request): Promise<Response> {
  const ctx = await currentMember();
  if (!ctx) return Response.json([], { status: 401 });
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const found = await searchFoods(ctx, query.slice(0, MAX_QUERY_LENGTH), 12);
  const foods = await getFoods(ctx, found.map(({ id }) => id));
  return Response.json(found.flatMap(({ id }) => foods.get(id) ?? []).map(toOption));
}
