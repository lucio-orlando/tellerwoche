import { sql } from "drizzle-orm";
import { expect, vi } from "vitest";
import { db } from "@/db/client";
import { completeSetup } from "@/server/accounts";
import { login } from "@/server/auth";
import type { Client } from "@/server/client";
import type { MemberCtx } from "@/server/ctx";
import { Browser } from "./browser";
import { createTestDatabase } from "./database";

export const APP_URL = "http://localhost:3000";
export const SETUP_TOKEN = "setup-token-".padEnd(32, "s");
export const PASSWORD = "correct horse battery";
export const NEW_PASSWORD = "purple lantern orbit";
export const admin = { name: "Anna", email: "anna@example.ch", password: PASSWORD };

export async function startDatabase(settings: Record<string, string> = {}) {
  const database = await createTestDatabase();
  const all = {
    DATABASE_URL: database.url,
    APP_URL,
    AUTH_SECRET: "a".repeat(32),
    SETUP_TOKEN,
    TRUSTED_PROXIES: "10.0.0.0/8",
    ...settings,
  };
  for (const [name, value] of Object.entries(all)) vi.stubEnv(name, value);
  return {
    ...database,
    async stop() {
      vi.unstubAllEnvs();
      await database.drop();
    },
  };
}

export async function emptyDatabase() {
  await db.execute(sql`
    truncate household, person, access_token, "user", session, login_challenge, rate_limit, security_event`);
}

export async function countRows(table: string) {
  const [row] = await db.execute<{ count: number }>(sql`select count(*)::int as count from ${sql.identifier(table)}`);
  return row!.count;
}

export async function eventTypes() {
  const events = await db.execute<{ type: string }>(sql`select type from security_event order by created_at`);
  return events.map(({ type }) => type);
}

export const setup = (overrides = {}) =>
  completeSetup({ setupToken: SETUP_TOKEN, householdName: "Testhaushalt", ...admin, ...overrides });

export const from = (address: string): Client => ({ address, userAgent: "Test browser" });

/** Logs in without two-factor and returns the member. */
export async function signIn(email = admin.email, password = PASSWORD, browser = new Browser()): Promise<MemberCtx> {
  const result = await login({ email, password }, from(browser.address));
  if (!("tokens" in result)) throw new Error("Expected a session");
  return browser.signIn(result.tokens);
}

export async function setupAdmin(browser = new Browser()) {
  await setup();
  return signIn(admin.email, PASSWORD, browser);
}

export const tokenOf = (url: string) => new URL(url).pathname.split("/").pop()!;
export const redirectTo = (path: string) =>
  expect.objectContaining({ digest: expect.stringMatching(`^NEXT_REDIRECT;.*;${path};`) });

export function formOf(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}
