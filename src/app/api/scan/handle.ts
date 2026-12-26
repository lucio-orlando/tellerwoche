import { ZodError } from "zod";
import { errorCodeOf } from "@/forms/form-state";
import type { ErrorCode } from "@/messages";
import { PERSON_HEADER } from "@/person-header";
import { type MemberCtx, memberOfPage } from "@/server/ctx";
import { getPantryFood, type PantryDetails } from "@/server/pantry";
import type { Booked, linkProduct, ScanAnswer } from "@/server/products";

/** What was wrong with a request. `fields` names the inputs that were missing or impossible. */
export type Refusal = { error: ErrorCode; fields?: string[] };
/** The food as it is after a package was booked or taken back, which saves the screen a second request. */
export type WithStock = { stock: PantryDetails };
export type LinkAnswer = Awaited<ReturnType<typeof linkProduct>>;

/**
 * Does the work of a route for the person whose page asks. Scans can wait for a while, and must not count as
 * those of whoever has signed in meanwhile. Without a `body`, there is nothing to read.
 */
export async function handle(request: Request, maxBytes: number | null, work: (ctx: MemberCtx, body: unknown) => Promise<object>): Promise<Response> {
  const ctx = await memberOfPage(request.headers.get(PERSON_HEADER));
  if (typeof ctx === "string") return Response.json(null, { status: ctx === "signedOut" ? 401 : 409 });
  const length = request.headers.get("content-length");
  if (maxBytes !== null && (length === null || Number(length) > maxBytes)) return refuse({ error: "invalidInput" }, 413);
  try {
    return Response.json(await work(ctx, maxBytes === null ? null : await request.json().catch(() => null)));
  } catch (error) {
    const code = errorCodeOf(error);
    const status = code === "unavailable" ? 500 : code === "notFound" ? 404 : 400;
    return refuse(error instanceof ZodError ? withFields(code, error) : { error: code }, status);
  }
}

/** With the stock that results, if a package was booked. */
export async function withStock<A extends ScanAnswer | LinkAnswer>(ctx: MemberCtx, answer: A): Promise<A | (Booked & WithStock)> {
  return answer.result === "booked" ? { ...answer, stock: await getPantryFood(ctx, answer.food.id) } : answer;
}

const refuse = (refusal: Refusal, status: number) => Response.json(refusal, { status });

/** The values of a food are one level deeper, and each has a field of its own. */
function withFields(error: ErrorCode, { issues }: ZodError): Refusal {
  const fields = issues.flatMap(({ path }) => (path[0] === "per100g" ? path[1] : path[0]) ?? []).map(String);
  return { error, fields: [...new Set(fields)] };
}
