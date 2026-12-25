import { afterEach, expect, test, vi } from "vitest";

async function warningsAtStart(settings: Record<string, string>) {
  vi.resetModules();
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("DATABASE_URL", "postgres://user:password@localhost:5432/meal");
  vi.stubEnv("APP_URL", "https://essen.example.ch");
  vi.stubEnv("AUTH_SECRET", "a".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "s".repeat(32));
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { register } = await import("@/instrumentation");
  register();
  const warnings = warn.mock.calls;
  warn.mockRestore();
  return warnings;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

test("in production, missing trusted proxies cause one warning", async () => {
  expect(await warningsAtStart({ NODE_ENV: "production", TRUSTED_PROXIES: "" })).toEqual([
    [expect.stringContaining("TRUSTED_PROXIES")],
  ]);
});

test.each([
  ["with trusted proxies", { NODE_ENV: "production", TRUSTED_PROXIES: "10.0.0.0/8" }],
  ["during development", { NODE_ENV: "development", TRUSTED_PROXIES: "" }],
])("there is no warning %s", async (_name, settings) => {
  expect(await warningsAtStart(settings)).toEqual([]);
});
