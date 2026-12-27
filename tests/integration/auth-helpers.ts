import { type SQL, sql } from "drizzle-orm";
import { TOTP, URI } from "otpauth";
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
    // Never the key or the settings of whoever runs the tests.
    ANTHROPIC_API_KEY: "",
    AI_MODEL: "",
    AI_MONTHLY_LIMIT_USD: "",
    AI_DAILY_REQUESTS: "",
    SMTP_URL: "",
    MAIL_FROM: "",
    BACKUP_PUBLIC_KEY: "",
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

/** Empties everything that refers to a household as well, which includes the shared foods. */
export async function emptyDatabase() {
  await db.execute(sql`
    truncate household, person, access_token, "user", session, login_challenge, rate_limit, security_event, ai_usage, mail cascade`);
}

export async function countRows(table: string) {
  const [row] = await db.execute<{ count: number }>(sql`select count(*)::int as count from ${sql.identifier(table)}`);
  return row!.count;
}

/** Makes every insert into a table fail until the returned function is called. */
export async function breakInserts(table: "person" | "user" | "security_event") {
  const name = sql.identifier(table);
  await db.execute(sql`alter table ${name} add constraint broken check (false) not valid`);
  return () => db.execute(sql`alter table ${name} drop constraint broken`);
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
  const { address, userAgent } = browser;
  const result = await login({ email, password }, { address, userAgent });
  if (!("tokens" in result)) throw new Error("Expected a session");
  return browser.signIn(result.tokens);
}

export async function setupAdmin(browser = new Browser()) {
  await setup();
  return signIn(admin.email, PASSWORD, browser);
}

/** What an authenticator app shows for the address that it was given. */
export const codeFor = (uri: string) => (URI.parse(uri) as TOTP).generate();

export const tokenOf = (url: string) => new URL(url).pathname.split("/").pop()!;
export const redirectTo = (path: string) =>
  expect.objectContaining({ digest: expect.stringMatching(`^NEXT_REDIRECT;.*;${path};`) });

export function formOf(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

/** It takes milliseconds, but on a busy machine, every connection can need seconds. Less than the limit of a test. */
const PATIENTLY = { timeout: 30_000, interval: 20 };

/**
 * Holds a lock while `work` runs. `waiting` resolves once that many connections queue behind it,
 * which forces the order in which simultaneous changes meet.
 */
export async function whileLocked(
  lock: SQL,
  work: (waiting: (count: number) => Promise<unknown>, tx: Pick<typeof db, "execute">) => Promise<void>,
) {
  await db.transaction(async (tx) => {
    await tx.execute(lock);
    const [holder] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    const queue = sql`
      with recursive queue as (
        select pid from pg_stat_activity where ${holder!.pid}::int = any(pg_blocking_pids(pid))
        union
        select a.pid from pg_stat_activity a join queue q on q.pid = any(pg_blocking_pids(a.pid))
      )
      select count(*)::int as count from queue`;
    // Asked outside the transaction, in which PostgreSQL would not show connections opened later.
    const waiting = (count: number) =>
      vi.waitUntil(async () => (await db.execute<{ count: number }>(queue))[0]!.count >= count, PATIENTLY);
    await work(waiting, tx);
  });
}

/** Resolves once a query of this test file waits for a lock. */
export const untilBlocked = () =>
  vi.waitUntil(
    async () =>
      (
        await db.execute(sql`
          select 1 from pg_stat_activity
          where application_name = current_setting('application_name') and cardinality(pg_blocking_pids(pid)) > 0`)
      ).length > 0,
    PATIENTLY,
  );

export const LOCK_USERS = sql`select 1 from "user" for update`;
