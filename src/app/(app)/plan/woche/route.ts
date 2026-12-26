import { askingMember } from "@/app/member-route";
import { getI18n } from "@/server/i18n";
import { dayAsked, loadWeekFor } from "../load-week";

/** The week of the page with the same query, for a page that stays open. A route, as it is asked for every minute. */
export async function GET(request: Request): Promise<Response> {
  const ctx = await askingMember(request);
  if (ctx instanceof Response) return ctx;
  const day = dayAsked(Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await loadWeekFor(ctx, day, await getI18n()));
}
