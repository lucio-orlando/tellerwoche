import { describe, expect, test } from "vitest";
import { AI_MODELS, costOf } from "@/domain/ai-cost";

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
