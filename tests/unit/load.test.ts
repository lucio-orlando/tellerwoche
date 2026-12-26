import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { load } from "@/app/(app)/plan/load";

const assign = vi.fn();
const onEnd = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("location", { assign });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const answerWith = (body: unknown, status = 200) => vi.stubGlobal("fetch", async () => Response.json(body, { status }));
/** Answers when the returned function is called. */
function answerLater() {
  const { promise, resolve } = Promise.withResolvers<Response>();
  const fetch = vi.fn((_url: string, _request?: RequestInit) => promise);
  vi.stubGlobal("fetch", fetch);
  return { fetch, answer: (body: unknown, status = 200) => resolve(Response.json(body, { status })) };
}
const settle = () => vi.advanceTimersByTimeAsync(0);

test("gives the answer", async () => {
  answerWith({ week: null });
  load("/plan", onEnd);
  await settle();
  expect(onEnd.mock.calls).toEqual([[{ week: null }]]);
  // Nothing is given up afterwards.
  expect(vi.getTimerCount()).toBe(0);
});

test("fails if the server does, or if there is no connection", async () => {
  answerWith(null, 500);
  load("/plan", onEnd);
  await settle();
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  load("/plan", onEnd);
  await settle();
  expect(onEnd.mock.calls).toEqual([["failed"], ["failed"]]);
});

const never = new Promise<never>(() => {});
test.each([
  ["no answer comes", never],
  ["the answer stops half-way", Promise.resolve({ status: 200, ok: true, json: () => never })],
])("fails after ten seconds if %s", async (_, answer) => {
  vi.stubGlobal("fetch", () => answer);
  load("/plan", onEnd);
  await vi.advanceTimersByTimeAsync(9_900);
  expect(onEnd).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  expect(onEnd.mock.calls).toEqual([["failed"]]);
});

test("says nothing if nobody waits for it any more, but lets the request go on", async () => {
  for (const status of [200, 401, 500]) {
    const { fetch, answer } = answerLater();
    const stop = load("/plan", onEnd);
    stop();
    // See `askServer`.
    expect(fetch.mock.calls).toEqual([["/plan", { keepalive: true }]]);
    answer({ week: null }, status);
    await settle();
  }
  await vi.advanceTimersByTimeAsync(10_000);
  expect(onEnd).not.toHaveBeenCalled();
  expect(assign).not.toHaveBeenCalled();
});

test("changes nothing any more if the answer comes after it has failed", async () => {
  for (const status of [200, 401]) {
    const { answer } = answerLater();
    load("/plan", onEnd);
    await vi.advanceTimersByTimeAsync(10_000);
    answer({ week: null }, status);
    await settle();
  }
  expect(onEnd.mock.calls).toEqual([["failed"], ["failed"]]);
  expect(assign).not.toHaveBeenCalled();
});

test("leads to the login if somebody was signed out", async () => {
  answerWith(null, 401);
  load("/plan", onEnd);
  await settle();
  expect(onEnd).not.toHaveBeenCalled();
  expect(assign).toHaveBeenCalledWith("/login");
});
