import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { PERSON_HEADER } from "@/person-header";
import type { MemberCtx } from "@/server/ctx";
import { setupAdmin, startDatabase } from "./auth-helpers";
import { Browser } from "./browser";
import { routes } from "./isolation-checks";

vi.mock("next/headers", () => import("./next-headers"));

let database: Awaited<ReturnType<typeof startDatabase>>;
let browser: Browser;
let anna: MemberCtx;
beforeAll(async () => {
  database = await startDatabase();
  browser = new Browser();
  anna = await setupAdmin(browser);
});
afterAll(() => database.stop());

type Refusals = {
  /** What visitors get. */
  signedOut: unknown;
  /** What somebody gets on a page that was made for somebody else. Missing if the route does not ask for whom it was made. */
  otherPerson?: unknown;
  /** The most that can be sent, and the answer to more. Missing if nothing is read. */
  tooLarge?: [maxBytes: number, answer: unknown];
};

const quiet = { signedOut: [401, null], otherPerson: [409, null] };
const invalid = [413, { error: "invalidInput" }];
const withCode = { signedOut: [401, { error: "signedOut" }], otherPerson: [409, { error: "otherPerson" }] };
/** What every route for signed-in people refuses before it does anything. */
const ROUTES: Record<string, Refusals> = {
  "app/(app)/plan/auswahl/route GET": { signedOut: [401, null] },
  "app/(app)/plan/uebernehmen/route GET": { signedOut: [401, null] },
  "app/(app)/plan/vorschlaege/route POST": { signedOut: [401, null], tooLarge: [20_000, [413, null]] },
  "app/(app)/plan/woche/route GET": quiet,
  "app/(app)/rezepte/lebensmittel/route GET": { signedOut: [401, []] },
  "app/(app)/vorrat/[id]/route GET": withCode,
  "app/(app)/vorrat/[id]/route PUT": { ...withCode, tooLarge: [200, invalid] },
  "app/(app)/vorrat/suche/route GET": quiet,
  "app/api/scan/[id]/route DELETE": quiet,
  "app/api/scan/[id]/route PUT": { ...quiet, tooLarge: [3000, invalid] },
  "app/api/scan/now/route POST": { ...quiet, tooLarge: [40_000, invalid] },
  "app/api/scan/route POST": { ...quiet, tooLarge: [500, invalid] },
  "app/api/shopping/route GET": quiet,
  "app/api/shopping/route POST": { ...quiet, tooLarge: [50_000, invalid] },
};
/** The first is for everybody. The second is the same for whoever is signed in. To visitors, the others only say that there is no such picture. */
const OTHERS = ["app/api/health/route GET", "app/api/session/route GET", "app/bilder/[id]/klein/route GET", "app/bilder/[id]/route GET"];

type Ask = { by?: Browser; person?: string; length?: number | null };
async function ask(name: string, { by = browser, person = anna.personId, length = 2 }: Ask): Promise<[status: number, body: unknown]> {
  const route = (await routes()).get(name) as unknown as (request: Request, context: object) => Promise<Response>;
  const method = name.split(" ")[1]!;
  const headers = { [PERSON_HEADER]: person, ...(length !== null && { "content-length": String(length) }) };
  const body = ["GET", "DELETE"].includes(method) ? undefined : "{}";
  const request = new Request("http://localhost:3000/", { method, body, headers });
  const response = await by.run(() => route(request, { params: Promise.resolve({ id: crypto.randomUUID() }) }));
  return [response.status, await response.json()];
}

test("every route is listed here", async () => {
  expect([...(await routes()).keys()].sort()).toEqual([...Object.keys(ROUTES), ...OTHERS].sort());
});

test.each(Object.entries(ROUTES))("%s", async (name, { signedOut, otherPerson, tooLarge }) => {
  // Whoever is signed out learns nothing else, whatever is wrong besides.
  expect(await ask(name, { by: new Browser(), person: "", length: 1_000_000 })).toEqual(signedOut);
  for (const person of [crypto.randomUUID(), ""]) {
    const answer = await ask(name, { person, length: 1_000_000 });
    if (otherPerson) expect(answer).toEqual(otherPerson);
    else expect(answer[0]).not.toBe(409);
  }
  if (!tooLarge) return;
  const [maxBytes, refusal] = tooLarge;
  expect(await ask(name, { length: maxBytes + 1 })).toEqual(refusal);
  // Nobody knows how long it is.
  expect(await ask(name, { length: null })).toEqual(refusal);
  expect((await ask(name, { length: maxBytes }))[0]).not.toBe(413);
});

test("another website can change nothing through any of them", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const name of Object.keys(ROUTES).filter((one) => !one.endsWith("GET"))) {
    const [file, method] = name.split(" ");
    const path = file!.replace(/^app/, "").replace("/(app)", "").replace("/route", "").replace("[id]", crypto.randomUUID());
    for (const headers of [new Headers({ origin: "https://evil.example" }), new Headers({ "sec-fetch-site": "cross-site" })]) {
      expect((await browser.request(path, { method, headers })).response.status, name).toBe(403);
    }
  }
  log.mockRestore();
});
