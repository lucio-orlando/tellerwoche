import { z } from "zod";
import { currentMember } from "@/server/ctx";
import { type EarlierWeek, getEarlierWeek } from "@/server/take-over";

const query = z.object({ woche: z.string(), vor: z.coerce.number().optional() });

/** The meals of an earlier week, to choose from. A route, as a week that somebody has paged past must not hold up the next one. */
export async function GET(request: Request): Promise<Response> {
  const ctx = await currentMember();
  if (!ctx) return Response.json(null, { status: 401 });
  try {
    const { woche: monday, vor: weeksAgo } = query.parse(Object.fromEntries(new URL(request.url).searchParams));
    return Response.json({ week: await getEarlierWeek(ctx, { monday, weeksAgo }) } satisfies { week: EarlierWeek | null });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json(null, { status: 400 });
    throw error;
  }
}
