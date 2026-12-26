/** The models that the app can use. A price for each is required below, or else the limit could not hold. */
export const AI_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"] as const;
export type AiModel = (typeof AI_MODELS)[number];

/** The most that AI may ever cost and do. Settings can only lower these limits, see src/env.ts. */
export const AI_LIMITS = { usdPerMonth: 2, requestsPerPersonAndDay: 30 };

/** Money is counted in millionths of a US dollar, so that sums are exact. */
export const MICRO_USD = 1_000_000;

/** In US dollars per million tokens, which are also millionths of a dollar per token. */
type Price = { input: number; output: number };

// https://platform.claude.com/docs/en/about-claude/pricing, December 2026
const PRICES: Record<AiModel, Price & { long?: Price }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, long: { input: 0.5, output: 2.5 } },
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-opus-5-6": { input: 4, output: 20 },
};
/** Longer requests cost the long price, if there is one, for all of their tokens. */
const LONG = 100_000;
/** The longest answer, twice as long as a long recipe, as the model may think before it answers. */
export const MAX_OUTPUT_TOKENS = 16_000;
/** Some writing to the cache costs less. */
const CACHE_WRITE = 2;

/** Output includes the thinking. */
export type Tokens = { input: number; output: number; cacheWrite?: number; cacheRead?: number };

/** What a request costs at the most, in millionths of a dollar. */
export function costOf(model: AiModel, { input, output, cacheWrite = 0, cacheRead = 0 }: Tokens): number {
  const { long, ...normal } = PRICES[model];
  const price = input + cacheWrite + cacheRead > LONG ? (long ?? normal) : normal;
  return Math.ceil((input + cacheWrite * CACHE_WRITE + cacheRead) * price.input + output * price.output);
}

/** The most that any request can cost. None is long enough for the long price, see src/server/ai/claude.ts. */
export const highestCostOf = (model: AiModel): number => costOf(model, { input: LONG, output: MAX_OUTPUT_TOKENS });
