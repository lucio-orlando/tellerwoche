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

/** How many letters of an answer fit into a request, so that it is there well before the time is over. */
const LETTERS_PER_REQUEST = 9000;

/** The texts of a recipe in as few requests as possible. `languages` says into how many each is translated. */
export function inRequests(texts: string[], languages: number): string[][] {
  const requests: string[][] = [];
  let left = 0;
  for (const text of texts) {
    left -= text.length * languages;
    if (left < 0) {
      requests.push([]);
      left = LETTERS_PER_REQUEST - text.length * languages;
    }
    requests.at(-1)!.push(text);
  }
  return requests;
}

/** Tokens per letter, a bit more than usual. */
const PER_LETTER = 0.4;
/** The instructions, and what the model thinks before it answers. */
const AROUND = { input: 1200, output: 300 };
/** The index of a text and the signs around it, in the question and in the answer. */
const PER_TEXT = { input: 14, output: 16 };

/** About what it costs to translate these recipes, in millionths of a dollar. Nobody knows it exactly before. */
export function usualTranslationCost(model: AiModel, recipes: { texts: string[]; languages: number }[]): number {
  const requests = recipes.flatMap(({ texts, languages }) => inRequests(texts, languages).map((part) => ({ part, languages })));
  const costs = requests.map(({ part, languages }) => {
    const letters = part.reduce((sum, text) => sum + text.length, 0) * PER_LETTER;
    return costOf(model, {
      input: AROUND.input + letters + part.length * PER_TEXT.input,
      output: AROUND.output + letters * languages + part.length * PER_TEXT.output,
    });
  });
  return costs.reduce((sum, cost) => sum + cost, 0);
}
