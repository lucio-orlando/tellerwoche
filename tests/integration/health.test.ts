import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createTestDatabase } from "./database";

let database: Awaited<ReturnType<typeof createTestDatabase>>;

beforeAll(async () => {
  database = await createTestDatabase();
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("AUTH_SECRET", "a".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "s".repeat(32));
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await database.drop();
});

// The client and settings are read once, so each case loads the route afresh.
async function loadRoute(databaseUrl: string) {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", databaseUrl);
  return import("@/app/api/health/route");
}

test("health reports the database", async () => {
  const { GET } = await loadRoute(database.url);
  const res = await GET();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

test("health reports an unreachable database", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { GET } = await loadRoute("postgres://test:test@127.0.0.1:1/test");
  const res = await GET();
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ ok: false });
  // The log has to say why, not only which query failed.
  expect(log).toHaveBeenCalledExactlyOnceWith("Health check failed:", expect.stringContaining("ECONNREFUSED"));
  log.mockRestore();
});
