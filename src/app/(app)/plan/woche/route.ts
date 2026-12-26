import { PERSON_HEADER } from "@/person-header";
import { memberOfPage } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { dayAsked, loadWeekFor } from "../load-week";

/** The week of the page with the same query, for a page that stays open. A route, as it is asked for every minute. */
export async function GET(request: Request): Promise<Response> {
  const ctx = await memberOfPage(request.headers.get(PERSON_HEADER));
  if (typeof ctx === "string") return Response.json(null, { status: ctx === "signedOut" ? 401 : 409 });
  const day = dayAsked(Object.fromEntries(new URL(request.url).searchParams));
  return Response.json(await loadWeekFor(ctx, day, await getI18n()));
}
