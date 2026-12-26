import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { load } from "@/app/(app)/plan/load";

const assign = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("location", { assign });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  assign.mockReset();
});

const answerWith = (body: unknown, status = 200) => vi.stubGlobal("fetch", async () => Response.json(body, { status }));
/** Like a connection over which nothing comes any more, until somebody gives up. */
const until = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));

test("gives the answer", async () => {
  answerWith({ week: null });
  expect(await load("/plan", new AbortController())).toEqual({ week: null });
  // Nothing is given up afterwards.
  expect(vi.getTimerCount()).toBe(0);
});

test("fails if the server does, or if there is no connection", async () => {
  answerWith(null, 500);
  expect(await load("/plan", new AbortController())).toBe("failed");
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  expect(await load("/plan", new AbortController())).toBe("failed");
});

test.each([
  ["no answer comes", (signal: AbortSignal) => until(signal)],
  ["the answer stops half-way", async (signal: AbortSignal) => ({ status: 200, ok: true, json: () => until(signal) })],
])("fails after ten seconds if %s", async (_, answer) => {
  vi.stubGlobal("fetch", (_url: string, { signal }: { signal: AbortSignal }) => answer(signal));
  const done = vi.fn();
  void load("/plan", new AbortController()).then(done);
  await vi.advanceTimersByTimeAsync(9_900);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  expect(done).toHaveBeenCalledWith("failed");
});

test("says nothing if nobody waits for it any more", async () => {
  vi.stubGlobal("fetch", (_url: string, { signal }: { signal: AbortSignal }) => until(signal));
  const request = new AbortController();
  const answer = load("/plan", request);
  request.abort();
  expect(await answer).toBeUndefined();
});

test("leads to the login if somebody was signed out", async () => {
  answerWith(null, 401);
  expect(await load("/plan", new AbortController())).toBeUndefined();
  expect(assign).toHaveBeenCalledWith("/login");
});
