import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { login, LoginFailedError } from "@/server/auth";
import { clientOf } from "@/server/client";
import { limitClient, RateLimitedError, reserveAttempt, tryAttempt } from "@/server/rate-limit";
import { admin, countRows, emptyDatabase, PASSWORD, setup, startDatabase } from "./auth-helpers";

let database: Awaited<ReturnType<typeof startDatabase>>;
// This file covers an installation without trusted proxies.
beforeAll(async () => {
  database = await startDatabase({ TRUSTED_PROXIES: "" });
});
afterAll(() => database.stop());
beforeEach(emptyDatabase);

const inventedAddress = (n: number) => clientOf(new Headers({ "x-forwarded-for": `203.0.113.${n}` }));

test("simultaneous attempts cannot exceed the limit", async () => {
  const results = await Promise.allSettled(Array.from({ length: 30 }, () => reserveAttempt([{ key: "import", max: 5, windowSec: 60 }])));
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(5);
  const refused = results.filter((result) => result.status === "rejected");
  expect(refused.every((result) => result.reason instanceof RateLimitedError)).toBe(true);
  await reserveAttempt([{ key: "other", max: 5, windowSec: 60 }]);
});

test("the window slides and old counts are removed", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const start = Date.now();
    const limit = { key: "key", max: 2, windowSec: 60 };
    await reserveAttempt([limit]);
    vi.setSystemTime(start + 40_000);
    await reserveAttempt([limit]);
    await expect(reserveAttempt([limit])).rejects.toThrow(RateLimitedError);
    vi.setSystemTime(start + 61_000); // Only the first attempt has left the window.
    await reserveAttempt([limit]);
    await expect(reserveAttempt([limit])).rejects.toThrow(RateLimitedError);
    vi.setSystemTime(start + 200_000);
    await reserveAttempt([{ ...limit, key: "other" }]);
    expect(await countRows("rate_limit")).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

test("an attempt counts against all limits or none, and can be taken back", async () => {
  const wide = { key: "wide", max: 3, windowSec: 60 };
  const narrow = { key: "narrow", max: 1, windowSec: 60 };
  const release = await reserveAttempt([wide, narrow]);
  await expect(reserveAttempt([wide, narrow])).rejects.toThrow(RateLimitedError);
  await reserveAttempt([wide]);
  await reserveAttempt([wide]); // Fits only because the refused attempt did not count.
  await expect(reserveAttempt([wide])).rejects.toThrow(RateLimitedError);
  await release();
  await reserveAttempt([wide, narrow]);
  await expect(reserveAttempt([wide])).rejects.toThrow(RateLimitedError);
});

test("whoever is only told to wait learns for how long, and nothing counts then", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const wide = { key: "wide", max: 3, windowSec: 600 };
    const narrow = { key: "narrow", max: 1, windowSec: 60 };
    expect(await tryAttempt([wide, narrow])).toHaveProperty("release");
    vi.setSystemTime(Date.now() + 14_500);
    expect(await tryAttempt([wide, narrow])).toEqual({ retryAfterSec: 46 });
    expect(await tryAttempt([wide])).toHaveProperty("release");
    const last = await tryAttempt([wide]);
    expect(await tryAttempt([narrow, wide])).toEqual({ retryAfterSec: 586 });
    if ("release" in last) await last.release();
    expect(await tryAttempt([wide])).toHaveProperty("release");
    // It is no attack, so no event is recorded.
    expect(await countRows("security_event")).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("without trusted proxies, the limit per account still works", async () => {
  await setup();
  const attempt = (email: string, password: string, n: number) => login({ email, password }, inventedAddress(n));
  for (let n = 1; n <= 100; n++) {
    await expect(attempt(admin.email, "wrong password", n)).rejects.toThrow(LoginFailedError);
  }
  await expect(attempt(admin.email, PASSWORD, 101)).rejects.toThrow(RateLimitedError);
  await expect(attempt("other@example.ch", PASSWORD, 101)).rejects.toThrow(LoginFailedError);
}, 30_000);

test("without trusted proxies, invented addresses do not evade the shared limit", async () => {
  for (let n = 1; n <= 100; n++) await limitClient("setup", inventedAddress(n));
  await expect(limitClient("setup", inventedAddress(101))).rejects.toThrow(RateLimitedError);
});
