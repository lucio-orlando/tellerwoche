import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, type MockInstance, test, vi } from "vitest";
import { WRONG_ADDRESS } from "@/wrong-address";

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

describe("a form from another address than APP_URL", () => {
  const HOUR = 60 * 60 * 1000;
  let hour = 0;
  let log: MockInstance<typeof console.warn>;
  beforeEach(() => {
    log = vi.spyOn(console, "warn").mockImplementation(() => {});
    // Every test starts with an hour of its own.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + (hour += 2 * HOUR) });
    return () => {
      log.mockRestore();
      vi.useRealTimers();
    };
  });
  const send = (origin: string) => proxy(new NextRequest("http://localhost:3000/login", { method: "POST", headers: { origin } }));
  const lines = () => log.mock.calls.map(([line]) => String(line));

  test("is refused with a word that the page understands, and the log says once which address is right", async () => {
    for (let i = 0; i < 3; i++) {
      const answer = await send("http://127.0.0.1:3000");
      expect([answer.status, answer.headers.get("content-type"), await answer.text()]).toEqual([403, "text/plain", WRONG_ADDRESS]);
    }
    expect(lines()).toEqual(["Refused a form that was sent from http://127.0.0.1:3000. Forms only work at APP_URL, which is http://localhost:3000."]);
  });

  test("nobody can fill the log with it, or write there what they like", async () => {
    await send(`https://anna:geheim@${"a".repeat(5000)}.example`);
    await send("null");
    await send("not an address, but anna@example.ch");
    for (let i = 0; i < 50; i++) await send(`https://${i}.example`);
    const written = lines();
    expect(written.length).toBeLessThanOrEqual(5);
    expect(Math.max(...written.map((line) => line.length))).toBeLessThan(250);
    expect(written.join()).not.toMatch(/anna|geheim/);
    expect(written.join()).toContain("an unknown page");
  });

  test("nor can strangers keep the address of the owner out of it for longer than an hour", async () => {
    for (let i = 0; i < 20; i++) await send(`https://${i}.example`);
    await send("http://192.168.1.20:3000");
    expect(lines()).toHaveLength(5);
    vi.setSystemTime(Date.now() + HOUR + 1000);
    await send("http://192.168.1.20:3000");
    expect(lines()).toHaveLength(6);
    expect(lines().at(-1)).toContain("http://192.168.1.20:3000");
  });

  test("everything else is let through without a word", async () => {
    expect((await send("http://localhost:3000")).status).toBe(200);
    expect(lines()).toEqual([]);
  });
});
