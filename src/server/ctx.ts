import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db/client";
import { session, user } from "@/db/schema/auth";
import { person } from "@/db/schema/people";
import type { Locale } from "@/i18n/locale";
import { cookieName } from "./cookies";
import { ForbiddenError } from "./errors";
import { verifyAccessToken } from "./session";

/** The signed-in member. Functions that act for a member take it first and filter by `householdId`. */
export type MemberCtx = {
  userId: string;
  householdId: string;
  personId: string;
  role: "admin" | "member";
  sessionId: string;
  /** The language stored on the login, or null to follow the browser. */
  locale: Locale | null;
};

/** Looked up once per page, however many parts of it ask. */
export const currentMember = cache(async (): Promise<MemberCtx | undefined> => {
  const accessToken = (await cookies()).get(cookieName("access_token"))?.value;
  return accessToken ? findMember(accessToken) : undefined;
});

export async function requireMember(): Promise<MemberCtx> {
  return (await currentMember()) ?? redirect("/login");
}

/**
 * The member who acts on a page that was made for `personId`. Somebody else can have signed in since, in another
 * tab, and must not do under their name what is left on that page.
 */
export async function memberOfPage(personId: string | null): Promise<MemberCtx | "signedOut" | "otherPerson"> {
  const ctx = await currentMember();
  if (!ctx) return "signedOut";
  return ctx.personId === personId ? ctx : "otherPerson";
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
    .select({ householdId: person.householdId, personId: person.id, role: person.role, locale: user.locale })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .innerJoin(person, eq(person.userId, user.id))
    .where(
      and(eq(session.id, claims.sessionId), eq(session.userId, claims.userId), gt(session.expiresAt, new Date())),
    );
  return member && { ...claims, ...member };
}
