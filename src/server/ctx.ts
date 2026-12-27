import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db/client";
import { session, user } from "@/db/schema/auth";
import { person } from "@/db/schema/people";
import { isOnServer } from "@/env";
import type { Locale } from "@/i18n/locale";
import { cookieName } from "./cookies";
import { languageOfRequest } from "./language";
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
  /** The language they read in now, whichever of the two it comes from. */
  language: Locale;
};

/** On a server, a login without a second step is good for nothing but setting it up. */
type Login = { ctx: MemberCtx; needsSecondStep: boolean };

/**
 * Whoever has given their password. The second step may still be missing, so only what sets it up may ask for
 * them. Everything else asks for a member. Looked up once per page, however many parts of it ask.
 */
export const currentLogin = cache(async (): Promise<Login | undefined> => {
  const accessToken = (await cookies()).get(cookieName("access_token"))?.value;
  return accessToken ? findLogin(accessToken) : undefined;
});

export async function requireLogin(): Promise<Login> {
  return (await currentLogin()) ?? redirect("/login");
}

export async function currentMember(): Promise<MemberCtx | undefined> {
  const login = await currentLogin();
  return login && !login.needsSecondStep ? login.ctx : undefined;
}

export async function requireMember(): Promise<MemberCtx> {
  return (await currentMember()) ?? redirect(await entrance());
}

/** Where somebody goes who is no member yet. */
export const entrance = async () => ((await currentLogin()) ? "/zweiter-schritt" : "/login");

/**
 * The member who acts on a page that was made for `personId`. Somebody else can have signed in since, in another
 * tab, and must not do under their name what is left on that page.
 */
export const memberOfPage = async (personId: string | null) => ofPage(await currentMember(), personId);

/** The same for the setup of the second step. */
export const loginOfPage = async (personId: string | null) => ofPage((await currentLogin())?.ctx, personId);

function ofPage(ctx: MemberCtx | undefined, personId: string | null): MemberCtx | "signedOut" | "otherPerson" {
  if (!ctx) return "signedOut";
  return ctx.personId === personId ? ctx : "otherPerson";
}

/** Everything but the two IDs comes from the database, so a removal or a new role applies at once. */
async function findLogin(accessToken: string): Promise<Login | undefined> {
  const claims = await verifyAccessToken(accessToken);
  if (!claims) return undefined;
  const [found] = await db
    .select({
      member: { householdId: person.householdId, personId: person.id, role: person.role, locale: user.locale },
      totpEnabledAt: user.totpEnabledAt,
    })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .innerJoin(person, eq(person.userId, user.id))
    .where(
      and(eq(session.id, claims.sessionId), eq(session.userId, claims.userId), gt(session.expiresAt, new Date())),
    );
  if (!found) return undefined;
  const ctx = { ...claims, ...found.member, language: await languageOfRequest(found.member.locale) };
  return { ctx, needsSecondStep: isOnServer() && !found.totpEnabledAt };
}
