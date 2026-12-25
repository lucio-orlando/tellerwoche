import { afterEach, expect, test, vi } from "vitest";

async function addressOf(forwardedFor: string | null, trustedProxies = "10.0.0.0/8,fd00::1") {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "postgres://user:password@localhost:5432/meal");
  vi.stubEnv("APP_URL", "https://essen.example.ch");
  vi.stubEnv("AUTH_SECRET", "a".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "s".repeat(32));
  vi.stubEnv("TRUSTED_PROXIES", trustedProxies);
  const { clientOf } = await import("@/server/client");
  return clientOf(new Headers(forwardedFor === null ? {} : { "x-forwarded-for": forwardedFor })).address;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

test.each([
  ["the only address", "203.0.113.7", "203.0.113.7"],
  ["not an invented one in front", "198.51.100.7, 203.0.113.7", "203.0.113.7"],
  ["not the proxies behind it", "198.51.100.7, 203.0.113.7, 10.0.0.2,fd00::1", "203.0.113.7"],
  ["one IPv6 network as one client", "2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64"],
  ["IPv4 written as IPv6", "::ffff:203.0.113.7", "203.0.113.7"],
  ["nothing behind something unreadable", "203.0.113.7, unknown", null],
  ["nothing from odd spellings", "0x7f.1", null],
  ["nothing when all are proxies", "10.0.0.1, 10.0.0.2", null],
  ["nothing without the header", null, null],
])("the client address is %s", async (_name, forwardedFor, address) => {
  expect(await addressOf(forwardedFor)).toBe(address);
});

test("without trusted proxies the header is ignored", async () => {
  expect(await addressOf("203.0.113.7", "")).toBeNull();
});
