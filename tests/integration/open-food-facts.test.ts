import type { IncomingMessage, ServerResponse } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import packageInfo from "../../package.json";
import { type Asker, createLookup } from "@/server/open-food-facts";
import { PUBLIC_ADDRESS, startWebsite } from "./local-web";

type Answer = (request: IncomingMessage, response: ServerResponse) => void;

const CODE = "7610200337450";
const OTHER_CODE = "4006381333931";

let service: Awaited<ReturnType<typeof startWebsite>>;
let answer: Answer;
let requests: IncomingMessage[];
let logged: string[];

beforeAll(async () => {
  service = await startWebsite((request, response) => {
    requests.push(request);
    answer(request, response);
  });
});
afterAll(() => service.stop());
beforeEach(() => {
  requests = [];
  logged = [];
  vi.spyOn(console, "error").mockImplementation((...parts) => void logged.push(parts.join(" ")));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const send =
  (body: unknown, status = 200, headers: Record<string, string> = {}): Answer =>
  (_request, response) =>
    response
      .writeHead(status, { "content-type": "application/json", ...headers })
      .end(typeof body === "string" ? body : JSON.stringify(body));
const found = (product: object) => send({ code: CODE, status: 1, status_verbose: "product found", product });

/** Somebody of one household who may ask, unless said otherwise. */
const newLookup = (totalMs?: number) => {
  const lookup = createLookup(service.network.connect([PUBLIC_ADDRESS]), totalMs);
  return (code: string, asker: Partial<Asker> = {}) => lookup(code, { household: "home", mayAsk: async () => ({ release: async () => {} }), ...asker });
};
const lookUp = (code = CODE) => newLookup()(code);
const productOf = async (product: object) => {
  answer = found(product);
  return (await lookUp()).product;
};

const NO_EXTRAS = { fibre: null, saturatedFat: null };
const NOTHING = { name: null, packageGrams: null, per100g: {}, extras: NO_EXTRAS };
const UNKNOWN = { product: null, answered: true };
const NOT_ANSWERED = { product: null, answered: false, reason: "service", retryAfterSec: 10 };
const limited = (retryAfterSec: number) => ({ product: null, answered: false, reason: "limit", retryAfterSec });

describe("a product", () => {
  test("comes with its name, size and values", async () => {
    const product = {
      product_name: "Flocons d’avoine",
      product_name_de: "Haferflocken",
      quantity: "500 g",
      nutriments: {
        "energy-kcal_100g": 372,
        "energy-kcal_unit": "kcal",
        energy_100g: 1556,
        proteins_100g: 13.5,
        fat_100g: 7,
        carbohydrates_100g: 58.7,
        sugars_100g: 0.7,
        fiber_100g: 10.04,
        "saturated-fat_100g": 1.3,
      },
    };
    answer = found(product);
    expect(await lookUp()).toEqual({
      product: {
        name: "Haferflocken",
        packageGrams: 500,
        per100g: { kcal: 372, protein: 13.5, fat: 7, carbs: 58.7 },
        extras: { fibre: 10, saturatedFat: 1.3 },
      },
      answered: true,
    });
    expect(logged).toEqual([]);
  });

  test("may lack everything", async () => {
    expect(await productOf({})).toEqual(NOTHING);
    expect(await productOf({ product_name: "", product_name_de: null, quantity: "", nutriments: [] })).toEqual(NOTHING);
  });

  test("has the general name if there is no German one", async () => {
    expect(await productOf({ product_name: "Pomodori pelati", product_name_de: " " })).toMatchObject({
      name: "Pomodori pelati",
    });
  });

  test("has a name of plain, short text", async () => {
    const nameOf = async (product_name: unknown) => (await productOf({ product_name }))?.name;
    expect(await nameOf("  Milch\u0000\n\t Drink\u202e \u200b2,7\u00a0% ")).toBe("Milch Drink 2,7 %");
    expect(await nameOf("Voll\u00adkorn")).toBe("Vollkorn");
    // The service stores these three in the way of HTML.
    expect(await nameOf("Chips &quot;Nature&quot; &lt;b&gt;")).toBe('Chips "Nature" <b>');
    expect(await nameOf("ü".repeat(5000))).toBe("ü".repeat(100));
    expect(await nameOf(`${"a".repeat(99)}🍞`)).toBe("a".repeat(99));
    expect(await nameOf("\u0007")).toBeNull();
    expect(await nameOf(["Milch"])).toBeNull();
  });

  test("keeps only values that are there and likely", async () => {
    const valuesOf = async (nutriments: unknown) => (await productOf({ nutriments }))?.per100g;
    expect(await valuesOf({ "energy-kcal_100g": 60, fat_100g: "", proteins_100g: null })).toEqual({ kcal: 60 });
    expect(await valuesOf({ fat_100g: "3.5", carbohydrates_100g: "viel" })).toEqual({ fat: 3.5 });
    expect(await valuesOf({ fat_100g: -2, proteins_100g: 135, carbohydrates_100g: 0 })).toEqual({ carbs: 0 });
    expect(await valuesOf({ fat_100g: 3.5999999999999996 })).toEqual({ fat: 3.6 });
    expect(await valuesOf("none")).toEqual({});
  });

  test("has fibre and saturated fat only where they fit the rest", async () => {
    const known = { "energy-kcal_100g": 372, proteins_100g: 13.5, fat_100g: 7, carbohydrates_100g: 58.7 };
    const extrasOf = async (nutriments: object) => (await productOf({ nutriments }))?.extras;
    expect(await extrasOf({ ...known, fiber_100g: "8.4", "saturated-fat_100g": "" })).toEqual({ fibre: 8.4, saturatedFat: null });
    expect(await extrasOf({ ...known, fiber_100g: 135, "saturated-fat_100g": 7.5 })).toEqual(NO_EXTRAS);
    // Kilojoules in place of kilocalories: nothing of that is taken over.
    expect(await extrasOf({ ...known, "energy-kcal_100g": 830, fat_100g: 1, fiber_100g: 8, "saturated-fat_100g": 1 })).toEqual(NO_EXTRAS);
    expect(await extrasOf({ fiber_100g: 8, "saturated-fat_100g": 1 })).toEqual(NO_EXTRAS);
  });

  test("gets its energy from kilojoules if nobody entered kilocalories", async () => {
    expect(await productOf({ nutriments: { energy_100g: 1556 } })).toMatchObject({ per100g: { kcal: 371.9 } });
  });

  test("with alcohol keeps the energy of it", async () => {
    const nutriments = { "energy-kcal_100g": 83, proteins_100g: 0.1, fat_100g: 0, carbohydrates_100g: 2.6 };
    expect((await productOf({ nutriments }))?.per100g).toEqual({});
    expect((await productOf({ nutriments: { ...nutriments, alcohol_100g: 13 } }))?.per100g.kcal).toBe(83);
  });
});

describe("the question", () => {
  test("names the code, the fields and this app, and nobody and nothing else", async () => {
    answer = found({});
    await lookUp();
    const [{ method, url, headers }] = requests as [IncomingMessage];
    expect(method).toBe("GET");
    expect(url).toBe(`/api/v2/product/${CODE}?fields=product_name,product_name_de,quantity,nutriments`);
    expect(headers).toEqual({
      host: "world.openfoodfacts.org",
      connection: "keep-alive",
      accept: "application/json",
      "user-agent": `Tellerwoche/${packageInfo.version}`,
    });
  });

  test.each([
    ["a wrong check digit", "7610200337451"],
    ["a label of the shop", "2100000012343"],
    ["a path", "../../cgi/user.pl"],
    ["nothing", ""],
  ])("is not asked for %s", async (_what, code) => {
    expect(await lookUp(code)).toEqual(UNKNOWN);
    expect(requests).toEqual([]);
  });

  test("uses the one code of a product", async () => {
    answer = found({});
    await lookUp(" 036000 291452 ");
    expect(requests[0]!.url).toContain("/product/0036000291452?");
  });
});

describe("an unknown product", () => {
  test.each([
    ["an answer that says so", send({ code: CODE, status: 0, status_verbose: "product not found" })],
    ["the status 404", send({ status: 0 }, 404)],
  ])("is known by %s", async (_what, unknown) => {
    answer = unknown;
    expect(await lookUp()).toEqual(UNKNOWN);
    expect(logged).toEqual([]);
  });

  test("is also one that another website has, which is not asked", async () => {
    answer = send("", 302, { location: "https://world.openbeautyfacts.org/api/v2/product/1" });
    expect(await lookUp()).toEqual(UNKNOWN);
    expect(requests).toHaveLength(1);
    expect(logged).toEqual(["Open Food Facts: status 302"]);
  });
});

describe("no answer", () => {
  test.each<[string, Answer, string]>([
    ["too many questions", send("", 429), "status 429"],
    ["a broken service", send("", 503), "status 503"],
    ["a page instead of data", send(`<html>${CODE}`), "no usable answer"],
    ["other data", send([CODE]), "no usable answer"],
    ["a huge answer", send({ status: 1, product: { product_name: "x".repeat(300_000) } }), "Response content exceeded max size"],
    ["a closed connection", (request) => request.socket.destroy(), "other side closed"],
  ])("because of %s is told apart and logged without the code", async (_what, broken, reason) => {
    answer = broken;
    expect(await lookUp()).toEqual(NOT_ANSWERED);
    expect(logged).toEqual([`Open Food Facts: ${reason}`]);
    expect(logged.join()).not.toContain(CODE);
  });

  test.each<[string, Answer]>([
    ["says nothing", () => {}],
    ["never ends", (_request, response) => void response.writeHead(200).write("{")],
  ])("comes in time from a service that %s", async (_what, slow) => {
    answer = slow;
    const start = performance.now();
    expect(await newLookup(200)(CODE)).toEqual(NOT_ANSWERED);
    expect(performance.now() - start).toBeLessThan(2000);
    expect(logged).toEqual(["Open Food Facts: The operation was aborted due to timeout"]);
  });
});

/** EAN-8 codes with the right check digit. */
const differentCodes = (count: number) =>
  Array.from({ length: count }, (_, i) => {
    const digits = String(1_000_000 + i);
    const sum = [...digits].reduce((total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 3 : 1), 0);
    return digits + ((10 - (sum % 10)) % 10);
  });

describe("the memory", () => {
  test("saves questions about the same code, also while the first one is open", async () => {
    answer = found({ product_name: "Milch" });
    const lookup = newLookup();
    const [first, second] = await Promise.all([lookup(CODE), lookup(CODE)]);
    expect(first.product?.name).toBe("Milch");
    expect(second).toEqual(first);
    await lookup(CODE);
    expect(requests).toHaveLength(1);
    await lookup(OTHER_CODE);
    expect(requests).toHaveLength(2);
  });

  test("lasts an hour, as somebody may add the product meanwhile", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    answer = send({ status: 0 }, 404);
    const lookup = newLookup();
    await lookup(CODE);
    vi.advanceTimersByTime(59 * 60_000);
    await lookup(CODE);
    expect(requests).toHaveLength(1);
    vi.advanceTimersByTime(2 * 60_000);
    await lookup(CODE);
    expect(requests).toHaveLength(2);
  });

  test("holds the last 200 products", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    answer = send({ status: 0 }, 404);
    const lookup = newLookup();
    const codes = differentCodes(201);
    for (const code of codes) {
      vi.advanceTimersByTime(5_000);
      await lookup(code);
    }
    await lookup(codes[1]!);
    expect(requests).toHaveLength(201);
    await lookup(codes[0]!);
    expect(requests).toHaveLength(202);
  });

  test("keeps a failure for ten seconds only", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const lookup = newLookup();
    answer = send("", 503);
    expect(await lookup(CODE)).toEqual(NOT_ANSWERED);
    answer = found({ product_name: "Milch" });
    vi.advanceTimersByTime(8_500);
    expect(await lookup(CODE)).toEqual({ ...NOT_ANSWERED, retryAfterSec: 2 });
    expect(requests).toHaveLength(1);
    vi.advanceTimersByTime(1_501);
    expect(await lookup(CODE)).toMatchObject({ product: { name: "Milch" }, answered: true });
  });

  test("does not depend on the clock of the server, which may be set anew", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    answer = send({ status: 0 }, 404);
    const lookup = newLookup();
    await lookup(CODE);
    vi.setSystemTime(Date.now() + 24 * 60 * 60_000);
    await lookup(CODE);
    expect(requests).toHaveLength(1);
  });
});

test("the service is asked at most 15 times a minute, as it wishes", async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  answer = send({ status: 0 }, 404);
  const lookup = newLookup();
  const codes = differentCodes(17);
  const results = [];
  for (const code of codes.slice(0, 16)) {
    results.push(await lookup(code));
    vi.advanceTimersByTime(1_000);
  }
  expect(results).toEqual([...Array(15).fill(UNKNOWN), limited(45)]);
  expect(requests).toHaveLength(15);
  // What it knows needs no question.
  expect(await lookup(codes[0]!)).toEqual(UNKNOWN);
  vi.advanceTimersByTime(60_001);
  expect(await lookup(codes[16]!)).toEqual(UNKNOWN);
  expect(requests).toHaveLength(16);
});

describe("who asks", () => {
  const allowed: Asker["mayAsk"] = async () => ({ release: async () => {} });
  const refused: Asker["mayAsk"] = async () => ({ retryAfterSec: 7 });

  test("gets no answer sooner because another household has asked, which would tell what it has scanned", async () => {
    answer = found({ product_name: "Milch" });
    const lookup = newLookup();
    await lookup(CODE);
    expect(await lookup(CODE, { household: "neighbours" })).toMatchObject({ answered: true });
    expect(requests).toHaveLength(2);
  });

  test("is counted only for a question that is really asked, and once for two at the same moment", async () => {
    answer = found({ product_name: "Milch" });
    const lookup = newLookup();
    const mayAsk = vi.fn(allowed);
    await Promise.all([lookup(CODE, { mayAsk }), lookup(CODE, { mayAsk })]);
    await lookup(CODE, { mayAsk });
    expect(mayAsk).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(1);
  });

  test("and may not takes nothing away from the others: no question, no place in the memory", async () => {
    answer = send({ status: 0 }, 404);
    const lookup = newLookup();
    await lookup(CODE);
    for (const code of differentCodes(250)) expect(await lookup(code, { mayAsk: refused })).toEqual(limited(7));
    await lookup(CODE);
    expect(requests).toHaveLength(1);
    for (const code of differentCodes(14)) expect(await lookup(code)).toEqual(UNKNOWN);
  });

  test("and may is not refused because somebody asks for the same who may not", async () => {
    answer = send({ status: 0 }, 404);
    const lookup = newLookup();
    const asking = [refused, refused, allowed, allowed].map((mayAsk) => lookup(CODE, { mayAsk }));
    expect(await Promise.all(asking)).toEqual([limited(7), limited(7), UNKNOWN, UNKNOWN]);
    expect(requests).toHaveLength(1);
  });

  test("pays nothing if the limit of the server is reached, before or meanwhile", async () => {
    answer = send({ status: 0 }, 404);
    const lookup = newLookup();
    const release = vi.fn(async () => {});
    const mayAsk = vi.fn(async () => ({ release }));
    const results = await Promise.all(differentCodes(17).map((code) => lookup(code, { mayAsk })));
    expect(results.filter((result) => !result.answered)).toEqual([limited(60), limited(60)]);
    expect(release).toHaveBeenCalledTimes(2);
    expect(await lookup(OTHER_CODE, { mayAsk })).toEqual(limited(60));
    expect(mayAsk).toHaveBeenCalledTimes(17);
    expect(requests).toHaveLength(15);
  });

  test("and cannot be counted gets an error, and the next one may try", async () => {
    answer = send({ status: 0 }, 404);
    const lookup = newLookup();
    const broken = lookup(CODE, { mayAsk: () => Promise.reject(new Error("no database")) });
    const next = lookup(CODE);
    await expect(broken).rejects.toThrow("no database");
    expect(await next).toEqual(UNKNOWN);
  });
});
