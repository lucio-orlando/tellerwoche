import { describe, expect, test } from "vitest";
import { AI_MODELS, costOf, inRequests, usualTranslationCost } from "@/domain/ai-cost";

const MILLION = 1_000_000;

describe("costOf, in millionths of a dollar", () => {
  test.each([
    ["claude-haiku-5-5", 100_000, 10_000 + 5_000],
    ["claude-sonnet-5-6", 100_000, 200_000 + 100_000],
    ["claude-opus-5-6", 100_000, 400_000 + 200_000],
  ] as const)("%s charges input and output", (model, input, cost) => {
    expect(costOf(model, { input, output: 10_000 })).toBe(cost);
  });

  test("a long request to Haiku costs five times as much, all of it", () => {
    expect(costOf("claude-haiku-5-5", { input: 100_001, output: 10_000 })).toBe(Math.ceil(50_000.5 + 25_000));
  });

  test("cached input counts for the length of a request", () => {
    expect(costOf("claude-haiku-5-5", { input: 60_000, output: 0, cacheRead: 40_001 })).toBe(Math.ceil(100_001 * 0.5));
  });

  // The app never asks for caching. If it happened anyway, the dearest rate must be counted.
  test("writing to a cache counts double, reading from it like other input", () => {
    expect(costOf("claude-opus-5-6", { input: 0, output: 0, cacheWrite: MILLION })).toBe(8 * MILLION);
    expect(costOf("claude-opus-5-6", { input: 0, output: 0, cacheRead: MILLION })).toBe(4 * MILLION);
  });

  test("a part of a millionth counts as a whole one", () => {
    expect(costOf("claude-haiku-5-5", { input: 1, output: 0 })).toBe(1);
  });

  test("the cheapest model comes first, as it is the default", () => {
    expect(AI_MODELS[0]).toBe("claude-haiku-5-5");
  });
});

describe("translating a recipe", () => {
  const usual = Array.from({ length: 18 }, (_, i) => `${i} ${"x".repeat(108)}`);

  test("costs a tenth or two of a cent per usual recipe and language", () => {
    const [one, two] = [1, 2].map((languages) => usualTranslationCost("claude-haiku-5-5", [{ texts: usual, languages }]));
    expect(one).toBeGreaterThan(500);
    expect(one).toBeLessThan(2000);
    // The recipe itself is only read once.
    expect(two! - one!).toBeLessThan(one!);
    expect(usualTranslationCost("claude-haiku-5-5", [])).toBe(0);
  });

  test("takes one request, and several for a long one, which keep every text once", () => {
    expect(inRequests(usual, 2)).toEqual([usual]);
    const long = Array.from({ length: 30 }, (_, i) => `${i} ${"x".repeat(900)}`);
    const parts = inRequests(long, 2);
    expect(parts.flat()).toEqual(long);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.length).toBeLessThan(10);
    // More languages need more room for the answer.
    expect(inRequests(long, 1).length).toBeLessThan(parts.length);
    expect(inRequests(["x".repeat(2000), "y".repeat(2000)], 3)).toHaveLength(2);
    expect(inRequests([], 2)).toEqual([]);
  });
});
