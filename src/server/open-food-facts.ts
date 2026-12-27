import { Agent, type buildConnector, request } from "undici";
import { z } from "zod";
import { APP_NAME } from "@/app-name";
import { parseBarcode } from "@/domain/barcode";
import { packageGrams, plausibleExtras, plausibleValues } from "@/domain/label";
import type { Macros } from "@/domain/nutrition";
import type { Extras } from "@/domain/strengths";
import packageInfo from "../../package.json";
import { describeError } from "./errors";
import { cut } from "./import/html";
import type { Permit } from "./rate-limit";

// Asks the public database Open Food Facts what a package says. It learns the code and the name of this
// app, and nothing about the household. Strangers write what it answers, so nothing of it is trusted.

const PRODUCTS = "https://world.openfoodfacts.org/api/v2/product";
const FIELDS = "product_name,product_name_de,quantity,nutriments";
const TOTAL_MS = 5_000;
const MAX_BYTES = 256 * 1024;
const MAX_NAME_LENGTH = 100;

/** What the service allows for one address. */
const QUESTIONS_PER_MINUTE = 15;
const MINUTE_MS = 60_000;

const MAX_ANSWERS = 200;
const REMEMBERED_MS = 60 * MINUTE_MS;
/** A service in trouble needs no more questions, and a person who tries again soon gets the same answer. */
const FAILURE_REMEMBERED_MS = 10_000;

const KJ_PER_KCAL = 4.184;

/** What nobody has entered, or what cannot be true, is null or left out. */
export type ProductFacts = { name: string | null; packageGrams: number | null; per100g: Partial<Macros>; extras: Extras };

/** Without an answer, nobody knows yet whether there is such a product, and asking again later may help. */
export type Lookup = { product: ProductFacts; answered: true } | { product: null; answered: true } | NotAnswered;
/** "limit": it was not even asked, as there were too many questions. */
export type NotAnswered = { product: null; answered: false; reason: "limit" | "service"; retryAfterSec: number };

const UNKNOWN: Lookup = { product: null, answered: true };
const NOT_ANSWERED: Lookup = {
  product: null, answered: false, reason: "service", retryAfterSec: FAILURE_REMEMBERED_MS / 1000,
};

const text = z.string().catch("");
// Numbers sometimes arrive as text. An empty one is unknown, not 0.
const amount = z
  .union([z.number(), z.string().max(20).regex(/^\d+(\.\d+)?$/).transform(Number)])
  .optional()
  .catch(undefined);
const nutriments = z.object({
  "energy-kcal_100g": amount,
  /** In kilojoules. */
  energy_100g: amount,
  proteins_100g: amount,
  fat_100g: amount,
  carbohydrates_100g: amount,
  fiber_100g: amount,
  "saturated-fat_100g": amount,
  /** In percent by volume. */
  alcohol_100g: amount,
});
const productAnswer = z.object({
  product_name: text,
  product_name_de: text,
  quantity: text,
  nutriments: nutriments.catch({}),
});
const serviceAnswer = z.union([
  z.object({ status: z.literal(1), product: productAnswer }),
  z.object({ status: z.literal(0) }),
]);

export type Asker = {
  /** Answers are only remembered for the same household. A quick answer would tell others what it has scanned. */
  household: string;
  /** Counts one more question for this person, which is taken back if it is not asked after all. */
  mayAsk: () => Promise<Permit>;
};

/** What is known about a code of `parseBarcode`. Only `mayAsk` can fail: see `Lookup` for what happened instead. */
export const lookupOpenFoodFacts = createLookup();

/** Tests replace how it connects. */
export function createLookup(connect?: buildConnector.connector, totalMs = TOTAL_MS) {
  const agent = new Agent({ connect, maxResponseSize: MAX_BYTES });
  const answers = new Map<string, Answer>();
  /** Who is just finding out whether they may ask, by the key of the answer. */
  const deciding = new Map<string, Promise<unknown>>();
  const limit = createLimit(QUESTIONS_PER_MINUTE, MINUTE_MS);

  function remembered(key: string): Answer | undefined {
    const known = answers.get(key);
    return known && known.until > performance.now() ? known : undefined;
  }

  function askNow(key: string, code: string): Answer {
    const lookup = ask(code, agent, totalMs).then((result) => {
      if (!result.answered) answer.until = performance.now() + FAILURE_REMEMBERED_MS;
      return result;
    });
    const answer = { lookup, until: performance.now() + REMEMBERED_MS };
    answers.delete(key);
    answers.set(key, answer);
    if (answers.size > MAX_ANSWERS) answers.delete(answers.keys().next().value!);
    return answer;
  }

  /** Asks if neither the person nor the server has asked too often. Otherwise it counts for nobody. */
  async function askIfAllowed(key: string, code: string, mayAsk: Asker["mayAsk"]): Promise<Answer | NotAnswered> {
    if (limit.waitMs() > 0) return tooMany(limit.waitMs());
    const permit = await mayAsk();
    if ("retryAfterSec" in permit) return tooMany(permit.retryAfterSec * 1000);
    // Others can have asked meanwhile.
    const waitMs = limit.waitMs();
    if (waitMs > 0) {
      await permit.release();
      return tooMany(waitMs);
    }
    limit.count();
    return askNow(key, code);
  }

  return async (input: string, { household, mayAsk }: Asker): Promise<Lookup> => {
    const barcode = parseBarcode(input);
    if (barcode?.kind !== "product") return UNKNOWN;
    const { code } = barcode;
    const key = `${household} ${code}`;
    // Whoever is first decides only for themselves: if they may not ask, the next one still may.
    while (deciding.has(key)) await deciding.get(key)!.catch(() => {});
    let answer: Answer | NotAnswered | undefined = remembered(key);
    if (!answer) {
      const decision = askIfAllowed(key, code, mayAsk).finally(() => deciding.delete(key));
      deciding.set(key, decision);
      answer = await decision;
    }
    if (!("lookup" in answer)) return answer;
    const result = await answer.lookup;
    return result.answered ? result : { ...result, retryAfterSec: secondsOf(answer.until - performance.now()) };
  };
}

type Answer = { lookup: Promise<Lookup>; until: number };

const secondsOf = (ms: number) => Math.max(1, Math.ceil(ms / 1000));
const tooMany = (waitMs: number): NotAnswered => ({ product: null, answered: false, reason: "limit", retryAfterSec: secondsOf(waitMs) });

/** Allows `times` within any period of `periodMs`. */
function createLimit(times: number, periodMs: number) {
  let recent: number[] = [];
  return {
    /** 0 if there is room for one more. */
    waitMs(): number {
      const now = performance.now();
      recent = recent.filter((time) => time > now - periodMs);
      return recent.length < times ? 0 : recent[0]! + periodMs - now;
    },
    count: () => void recent.push(performance.now()),
  };
}

async function ask(code: string, dispatcher: Agent, totalMs: number): Promise<Lookup> {
  try {
    const { statusCode, body } = await request(`${PRODUCTS}/${code}?fields=${FIELDS}`, {
      dispatcher,
      signal: AbortSignal.timeout(totalMs),
      headers: { accept: "application/json", "user-agent": `${APP_NAME}/${packageInfo.version}` },
    });
    if (statusCode === 200) return readAnswer(await body.text());
    // Whatever is not read ends with an error.
    body.on("error", () => {}).destroy();
    if (statusCode === 404) return UNKNOWN;
    logProblem(`status ${statusCode}`);
    // Cosmetics and the like have databases of their own, to which this one points. They are no food.
    return statusCode >= 300 && statusCode < 400 ? UNKNOWN : NOT_ANSWERED;
  } catch (error) {
    logProblem(describeError(error));
    return NOT_ANSWERED;
  }
}

function readAnswer(json: string): Lookup {
  const answer = serviceAnswer.safeParse(parseJson(json));
  // The errors of the parsers repeat parts of the answer, and so the code.
  if (!answer.success) throw new Error("no usable answer");
  return answer.data.status === 1 ? { product: factsOf(answer.data.product), answered: true } : UNKNOWN;
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

function factsOf({ product_name_de, product_name, quantity, nutriments }: z.infer<typeof productAnswer>): ProductFacts {
  const kilojoules = nutriments.energy_100g;
  const values = {
    kcal: nutriments["energy-kcal_100g"] ?? (kilojoules && kilojoules / KJ_PER_KCAL),
    protein: nutriments.proteins_100g,
    fat: nutriments.fat_100g,
    carbs: nutriments.carbohydrates_100g,
  };
  const per100g = rounded(plausibleValues(values, nutriments.alcohol_100g));
  const { fibre, saturatedFat } = plausibleExtras({ fibre: nutriments.fiber_100g, saturatedFat: nutriments["saturated-fat_100g"] }, per100g);
  return {
    name: plainName(product_name_de) || plainName(product_name) || null,
    packageGrams: packageGrams(quantity),
    per100g,
    extras: { fibre: fibre && tenth(fibre), saturatedFat: saturatedFat && tenth(saturatedFat) },
  };
}

const HTML: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"' };

/** One short line without characters that are invisible or change the direction of the text. */
function plainName(name: string): string {
  const line = cut(name, 1_000)
    // The service stores these three in the way of HTML.
    .replace(/&(?:lt|gt|quot);/g, (entity) => HTML[entity]!)
    .replace(/\p{Cf}/gu, "")
    .replace(/[\p{C}\s]+/gu, " ")
    .trim();
  return cut(line, MAX_NAME_LENGTH).trim();
}

/** Labels are no more exact than that. */
const tenth = (value: number) => Math.round(value * 10) / 10;
const rounded = (values: Partial<Macros>): Partial<Macros> =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [name, tenth(value)]));

const logProblem = (reason: string) => console.error(`Open Food Facts: ${reason}`);
