import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { session } from "@/db/schema/auth";
import { person } from "@/db/schema/people";
import { cookieName } from "./cookies";
import { describeError, ForbiddenError } from "./errors";
import { verifyAccessToken } from "./session";

/** The signed-in member. Functions that act for a member take it first and filter by `householdId`. */
export type MemberCtx = {
  userId: string;
  householdId: string;
  personId: string;
  role: "admin" | "member";
  sessionId: string;
};

export async function requireMember(): Promise<MemberCtx> {
  const accessToken = (await cookies()).get(cookieName("access_token"))?.value;
  const member = accessToken && (await findMember(accessToken));
  return member || redirect("/login");
}

export async function requireAdmin(): Promise<MemberCtx> {
  const ctx = await requireMember();
  if (ctx.role !== "admin") throw new ForbiddenError();
  return ctx;
}

/** Everything but the two IDs comes from the database, so a removal or a new role applies at once. */
async function findMember(accessToken: string): Promise<MemberCtx | undefined> {
  const claims = await verifyAccessToken(accessToken);
  if (!claims) return undefined;
  const [member] = await db
    .select({ householdId: person.householdId, personId: person.id, role: person.role })
    .from(session)
    .innerJoin(person, eq(person.userId, session.userId))
    .where(
      and(eq(session.id, claims.sessionId), eq(session.userId, claims.userId), gt(session.expiresAt, new Date())),
    )
    .catch((error: unknown) => {
      // Next.js logs whatever is thrown, and Drizzle's errors contain all parameters.
      throw new Error(`Session lookup failed: ${describeError(error)}`);
    });
  return member && { ...claims, ...member };
}
