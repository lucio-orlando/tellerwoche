import { ZodError } from "zod";
import { askingMember, readBody, statusOf } from "@/app/member-route";
import { errorCodeOf } from "@/forms/form-state";
import type { ErrorCode } from "@/messages";
import type { MemberCtx } from "@/server/ctx";
import { getPantryFood, type PantryDetails } from "@/server/pantry";
import type { Booked, linkProduct, ScanAnswer } from "@/server/products";

/** What was wrong with a request. `fields` names the inputs that were missing or impossible. */
export type Refusal = { error: ErrorCode; fields?: string[] };
/** The food as it is after a package was booked or taken back, which saves the screen a second request. */
export type WithStock = { stock: PantryDetails };
export type LinkAnswer = Awaited<ReturnType<typeof linkProduct>>;

/** Does the work of a route for the person whose page asks. Without `maxBytes`, there is nothing to read. */
export async function handle(request: Request, maxBytes: number | null, work: (ctx: MemberCtx, body: unknown) => Promise<object>): Promise<Response> {
  const ctx = await askingMember(request);
  if (ctx instanceof Response) return ctx;
  const body = maxBytes === null ? null : await readBody(request, maxBytes);
  if (body === undefined) return refuse({ error: "invalidInput" }, 413);
  try {
    return Response.json(await work(ctx, body));
  } catch (error) {
    const code = errorCodeOf(error);
    return refuse(error instanceof ZodError ? withFields(code, error) : { error: code }, statusOf(code));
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
