import { NextRequest } from "next/server";
import { beforeAll, expect, test, vi } from "vitest";

let proxy: (typeof import("@/proxy"))["proxy"];
beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgres://user:password@localhost:5432/meal");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("AUTH_SECRET", "a".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "s".repeat(32));
  ({ proxy } = await import("@/proxy"));
  return () => vi.unstubAllEnvs();
});

// Next.js takes the nonce for its scripts from the request. In 16.5 it also copies the headers of the answer
// there, which its documentation does not promise.
test.each(["/login", "/", "/rezepte"])("the page %s is drawn with the policy that the browser gets", async (path) => {
  const headers = { "content-security-policy": "script-src 'nonce-ZXZpbA=='" };
  const answer = await proxy(new NextRequest(`http://localhost:3000${path}`, { headers }));
  const policy = answer.headers.get("content-security-policy");
  expect(policy).toMatch(/'nonce-[\w+/]{22}=='/);
  expect(answer.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
});
