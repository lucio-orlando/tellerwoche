import type { IncomingMessage, ServerResponse } from "node:http";
import { brotliCompressSync, deflateSync, gzipSync, zstdCompressSync } from "node:zlib";
import { Client } from "undici";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { connectTo, createSafeFetch, FetchFailedError, type Network, UnsafeUrlError } from "@/server/import/safe-fetch";
import { HOME_ADDRESS, PUBLIC_ADDRESS, startWebsite } from "./local-web";

type Page = (request: IncomingMessage, response: ServerResponse) => void;

const HTML = { "content-type": "text/html; charset=utf-8" };
const pages = new Map<string, Page>();
let website: Awaited<ReturnType<typeof startWebsite>>;
let requests: IncomingMessage[] = [];

beforeAll(async () => {
  website = await startWebsite((request, response) => {
    requests.push(request);
    const page = pages.get(`http://${request.headers.host}${request.url}`) ?? pages.get(request.url!);
    if (page) page(request, response);
    else response.writeHead(404, HTML).end("not here");
  });
});
afterAll(() => website.stop());
afterEach(() => {
  pages.clear();
  requests = [];
  website.connections.length = 0;
});

const send =
  (body: string | Buffer, headers: Record<string, string> = HTML, status = 200): Page =>
  (_request, response) =>
    response.writeHead(status, headers).end(body);
const redirect = (location: string, status = 302) => send("", { location }, status);

function fetchPage(
  path: string,
  { maxBytes = 10_000, accept = "html" as "html" | "image", totalMs = 5000, network = {} as Partial<Network> } = {},
) {
  const url = path.startsWith("/") ? `http://recipes.example${path}` : path;
  return createSafeFetch({ ...website.network, ...network }, totalMs)(url, { maxBytes, accept });
}

const failsWith = (attempt: Promise<unknown>, reason: string) =>
  expect(attempt).rejects.toEqual(expect.objectContaining({ constructor: FetchFailedError, reason }));

describe("a page", () => {
  test("comes with its address and type", async () => {
    pages.set("/rezept?id=1", send("Grüezi"));
    const page = await fetchPage("/rezept?id=1#zutaten");
    expect(page).toEqual({
      body: Buffer.from("Grüezi"),
      finalUrl: "http://recipes.example/rezept?id=1",
      contentType: "text/html; charset=utf-8",
    });
  });

  test("is asked for like by a browser, without cookies", async () => {
    pages.set("/first", (_request, response) =>
      response.writeHead(302, { location: "/second", "set-cookie": "a=1" }).end(),
    );
    pages.set("/second", send("ok"));
    await fetchPage("/first");
    const { headers, method } = requests[1]!;
    expect(method).toBe("GET");
    expect(headers["user-agent"]).toMatch(/^Mozilla\/5\.0 /);
    expect(headers.host).toBe("recipes.example");
    expect(headers).not.toHaveProperty("cookie");
    expect(headers).not.toHaveProperty("referer");
    expect(headers).not.toHaveProperty("authorization");
  });

  test.each([
    ["a missing type", {}],
    ["a PDF", { "content-type": "application/pdf" }],
    ["an image", { "content-type": "image/png" }],
    ["something that only starts alike", { "content-type": "text/html-sandboxed" }],
  ])("is refused with %s", async (_name, headers) => {
    pages.set("/", send("x", headers));
    await failsWith(fetchPage("/"), "wrong_type");
  });

  test("an image is accepted only when one is wanted", async () => {
    pages.set("/a.png", send("x", { "content-type": "image/png" }));
    expect((await fetchPage("/a.png", { accept: "image" })).body.toString()).toBe("x");
    pages.set("/a.html", send("x"));
    await failsWith(fetchPage("/a.html", { accept: "image" }), "wrong_type");
  });

  test.each([
    [404, "not_found"],
    [410, "not_found"],
    [401, "blocked"],
    [403, "blocked"],
    [429, "blocked"],
    [500, "network"],
    [304, "network"],
  ])("with status %i fails with %s", async (status, reason) => {
    pages.set("/", send("", HTML, status));
    await failsWith(fetchPage("/"), reason);
  });
});

describe("the connection", () => {
  test("uses the address that was checked, even if a second lookup would differ", async () => {
    pages.set("/", send("ok"));
    const resolve = vi.fn<Network["resolve"]>().mockResolvedValue(["127.0.0.1"]).mockResolvedValueOnce([PUBLIC_ADDRESS]);
    await fetchPage("/", { network: { resolve } });
    expect(resolve).toHaveBeenCalledExactlyOnceWith("recipes.example");
    expect(website.connections).toEqual([[PUBLIC_ADDRESS]]);
  });

  test("goes to a pinned address without looking up the name again", async () => {
    pages.set("/", send("ok"));
    // Nobody can register this name, so looking it up would fail.
    const client = new Client(`http://recipes.invalid:${website.port}`, { connect: connectTo(["127.0.0.1"]) });
    const { statusCode, body } = await client.request({ path: "/", method: "GET" });
    expect([statusCode, await body.text()]).toEqual([200, "ok"]);
    await client.close();
  });

  test("tries the next address if one does not answer", async () => {
    pages.set("/", send("ok"));
    // Nothing listens on 127.0.0.2 here, and on Linux nothing on this port.
    const { port } = website;
    const client = new Client(`http://recipes.invalid:${port}`, { connect: connectTo(["127.0.0.2", "127.0.0.1"]) });
    const { statusCode, body } = await client.request({ path: "/", method: "GET" });
    await body.dump();
    expect(statusCode).toBe(200);
    await client.close();
  });

  test("checks newer addresses but uses only the older ones", async () => {
    pages.set("/", send("ok"));
    const both = async () => ["2606:4700:4700::1111", PUBLIC_ADDRESS];
    await fetchPage("/", { network: { resolve: both } });
    expect(website.connections).toEqual([[PUBLIC_ADDRESS]]);
    await failsWith(fetchPage("/", { network: { resolve: async () => ["2606:4700:4700::1111"] } }), "network");
    await failsWith(fetchPage("http://[2606:4700:4700::1111]/"), "network");
  });

  test.each([
    ["ENOTFOUND", "not_found"],
    ["ENODATA", "not_found"],
    ["ESERVFAIL", "network"],
  ])("fails when the name cannot be looked up: %s", async (code, reason) => {
    const resolve = () => Promise.reject(Object.assign(new Error(`queryA ${code} nas.internal`), { code }));
    const attempt = fetchPage("/", { network: { resolve } });
    await failsWith(attempt, reason);
    await expect(attempt).rejects.not.toHaveProperty("cause");
  });

  test("fails without details when nobody answers", async () => {
    const connect: Network["connect"] = () => (options, done) =>
      connectTo(["127.0.0.1"])({ ...options, protocol: "http:", port: "1" }, done);
    const attempt = fetchPage("/", { network: { connect } });
    await failsWith(attempt, "network");
    await expect(attempt).rejects.toThrow(/^Fetching failed: network$/);
  });

  test("does not hide mistakes in our own code", async () => {
    const resolve = () => Promise.reject(new TypeError("a bug"));
    await expect(fetchPage("/", { network: { resolve } })).rejects.toThrow("a bug");
  });
});

describe("the address of this app", () => {
  const OWN_NAME = "tellerwoche.example";
  const ownName = () => OWN_NAME;
  /** All names lead to the website, unless given here. */
  const names =
    (own: () => Promise<string[]>, others: Record<string, string[]> = {}): Network["resolve"] =>
    async (name) =>
      name === OWN_NAME ? own() : (others[name] ?? [PUBLIC_ADDRESS]);
  const atHome = async () => ["2606:4700::10", HOME_ADDRESS];

  test.each([
    ["its own name", `https://${OWN_NAME}/`],
    ["another name", "http://router.example/"],
    ["the address itself", `http://${HOME_ADDRESS}/`],
  ])("is refused by %s", async (_name, url) => {
    const resolve = names(atHome, { "router.example": [PUBLIC_ADDRESS, HOME_ADDRESS] });
    await expect(fetchPage(url, { network: { ownName, resolve } })).rejects.toThrow(UnsafeUrlError);
    expect(website.connections).toEqual([]);
  });

  test("is refused after a redirect", async () => {
    pages.set("/", redirect(`http://${HOME_ADDRESS}/`));
    await expect(fetchPage("/", { network: { ownName, resolve: names(atHome) } })).rejects.toThrow(UnsafeUrlError);
    expect(website.connections).toHaveLength(1);
  });

  test("may be an address in the settings", async () => {
    await expect(fetchPage(`http://${HOME_ADDRESS}/`)).rejects.toThrow(UnsafeUrlError);
  });

  test.each<[string, () => Promise<string[]>]>([
    ["cannot be found", () => Promise.reject(Object.assign(new Error("no"), { code: "ESERVFAIL" }))],
    ["is not answered", () => new Promise(() => {})],
  ])("does not stop imports if it %s", async (_name, own) => {
    pages.set("/", send("ok"));
    expect((await fetchPage("/", { network: { ownName, resolve: names(own) } })).body.toString()).toBe("ok");
  }, 20_000);
});

describe("redirects", () => {
  test("are followed, and every address is checked", async () => {
    pages.set("http://recipes.example/", redirect("https://www.recipes.example/a", 301));
    pages.set("http://www.recipes.example/a", redirect("b?c=d"));
    pages.set("http://www.recipes.example/b?c=d", send("arrived"));
    const resolve = vi.fn<Network["resolve"]>(async () => [PUBLIC_ADDRESS]);
    const page = await fetchPage("/", { network: { resolve } });
    expect(page.body.toString()).toBe("arrived");
    expect(page.finalUrl).toBe("https://www.recipes.example/b?c=d");
    expect(resolve.mock.calls.flat()).toEqual(["recipes.example", "www.recipes.example", "www.recipes.example"]);
  });

  test("may contain umlauts that are not encoded", async () => {
    pages.set("/alt", (_request, response) => {
      response.writeHead(302, { location: Buffer.from("/gemüse").toString("latin1") }).end();
    });
    pages.set("/gem%C3%BCse", send("ok"));
    expect((await fetchPage("/alt")).finalUrl).toBe("http://recipes.example/gem%C3%BCse");
  });

  test.each([
    "http://192.168.1.1",
    "http://[::ffff:c0a8:101]/",
    "//localhost/",
    "http://recipes.example:5432/",
    "http://user:pw@recipes.example/",
    "file:///etc/passwd",
    "http://",
  ])("to %s are refused", async (location) => {
    pages.set("/", redirect(location));
    await expect(fetchPage("/")).rejects.toThrow(UnsafeUrlError);
    expect(website.connections).toHaveLength(1);
  });

  test("to a name with a private address are refused", async () => {
    pages.set("/", redirect("http://router.example/"));
    const resolve = async (name: string) => [name === "router.example" ? "192.168.1.1" : PUBLIC_ADDRESS];
    await expect(fetchPage("/", { network: { resolve } })).rejects.toThrow(UnsafeUrlError);
    expect(website.connections).toHaveLength(1);
  });

  test("from https to http are refused", async () => {
    pages.set("/", redirect("http://recipes.example/other"));
    await expect(fetchPage("https://recipes.example/")).rejects.toThrow(UnsafeUrlError);
  });

  test("end after five", async () => {
    for (let step = 1; step <= 6; step++) pages.set(`/${step}`, redirect(`/${step + 1}`));
    pages.set("/7", send("arrived"));
    expect((await fetchPage("/2")).body.toString()).toBe("arrived");
    await failsWith(fetchPage("/1"), "network");
  });

  test("without a target fail", async () => {
    pages.set("/", send("", HTML, 302));
    await failsWith(fetchPage("/"), "network");
  });
});

describe("size", () => {
  const large = Buffer.alloc(5_000_000, "a");

  test("up to the limit is fine, one byte more is not", async () => {
    pages.set("/", send(large.subarray(0, 100_000)));
    expect((await fetchPage("/", { maxBytes: 100_000 })).body).toHaveLength(100_000);
    await failsWith(fetchPage("/", { maxBytes: 99_999 }), "too_large");
  });

  test("an endless page is cut off early", async () => {
    let sent = 0;
    let closed = false;
    pages.set("/", (_request, response) => {
      response.writeHead(200, HTML);
      response.on("close", () => (closed = true));
      const more = () => {
        while (!closed && response.write(large.subarray(0, 50_000))) sent += 50_000;
      };
      response.on("drain", more);
      more();
    });
    await failsWith(fetchPage("/", { maxBytes: 100_000 }), "too_large");
    await vi.waitUntil(() => closed);
    expect(sent).toBeLessThan(20_000_000);
  });

  test.each([
    ["gzip", gzipSync],
    ["x-gzip", gzipSync],
    ["br", brotliCompressSync],
  ])("is counted after unpacking %s", async (encoding, compress) => {
    pages.set("/bomb", send(compress(large), { ...HTML, "content-encoding": encoding }));
    await failsWith(fetchPage("/bomb", { maxBytes: 100_000 }), "too_large");
    pages.set("/page", send(compress("Zürcher Geschnetzeltes"), { ...HTML, "content-encoding": encoding }));
    expect((await fetchPage("/page")).body.toString()).toBe("Zürcher Geschnetzeltes");
  });

  test("compressed data that never unpacks to anything is cut off as well", async () => {
    let closed = false;
    const nothing = Buffer.concat(Array(1000).fill(gzipSync("")));
    pages.set("/", (_request, response) => {
      response.writeHead(200, { ...HTML, "content-encoding": "gzip" });
      response.on("close", () => (closed = true));
      const more = () => {
        while (!closed && response.write(nothing));
      };
      response.on("drain", more);
      more();
    });
    await failsWith(fetchPage("/", { maxBytes: 100_000 }), "too_large");
  });

  test.each([
    ["several layers", "gzip, gzip", gzipSync(gzipSync(large))],
    ["deflate", "deflate", deflateSync(large)],
    ["zstd", "zstd", zstdCompressSync(large)],
    ["an unknown one", "secret", Buffer.from("x")],
  ])("compression that was not asked for is refused: %s", async (_name, encoding, body) => {
    pages.set("/", send(body, { ...HTML, "content-encoding": encoding }));
    await failsWith(fetchPage("/"), "wrong_type");
  });

  test("broken compression fails", async () => {
    pages.set("/", send("not compressed", { ...HTML, "content-encoding": "gzip" }));
    await failsWith(fetchPage("/"), "network");
  });

  test("a body in tiny pieces arrives whole", async () => {
    pages.set("/", async (_request, response) => {
      response.writeHead(200, HTML);
      for (let index = 0; index < 3000; index++) {
        response.write(String(index % 10));
        if (index % 100 === 0) await new Promise(setImmediate);
      }
      response.end();
    });
    const { body } = await fetchPage("/");
    expect(body.toString()).toBe("0123456789".repeat(300));
  });
});

describe("time", () => {
  const stalls: [string, Page][] = [
    ["never answers", () => {}],
    ["stops in the middle", (_request, response) => void response.writeHead(200, HTML).write("half")],
    [
      "sends one byte at a time",
      (_request, response) => {
        response.writeHead(200, HTML);
        const timer = setInterval(() => response.write("a"), 20);
        response.on("close", () => clearInterval(timer));
      },
    ],
    [
      "sends compressed data slowly",
      (_request, response) => {
        response.writeHead(200, { ...HTML, "content-encoding": "gzip" });
        const bytes = gzipSync(Buffer.alloc(1000, "a"));
        let next = 0;
        const timer = setInterval(() => next < 10 && response.write(bytes.subarray(next, ++next)), 20);
        response.on("close", () => clearInterval(timer));
      },
    ],
    [
      "keeps redirecting slowly",
      (_request, response) => void setTimeout(() => response.writeHead(302, { location: "/" }).end(), 100),
    ],
  ];

  test.each(stalls)("is up when a server %s", async (_name, page) => {
    pages.set("/", page);
    const start = performance.now();
    await failsWith(fetchPage("/", { totalMs: 300 }), "timeout");
    expect(performance.now() - start).toBeLessThan(5000);
  }, 20_000);

  test("is up when a name is never found, or a connection never made", async () => {
    await failsWith(fetchPage("/", { totalMs: 100, network: { resolve: () => new Promise(() => {}) } }), "timeout");
    await failsWith(fetchPage("/", { totalMs: 100, network: { connect: () => () => {} } }), "timeout");
  });

  test("includes waiting for others, of whom only a few run at once", async () => {
    let open = 0;
    let most = 0;
    pages.set("/", (_request, response) => {
      most = Math.max(most, ++open);
      response.on("close", () => open--);
    });
    const safeFetch = createSafeFetch(website.network, 500);
    const start = performance.now();
    const attempts = Array.from({ length: 50 }, () => safeFetch("http://recipes.example/", { maxBytes: 10, accept: "html" }));
    await Promise.all(attempts.map((attempt) => failsWith(attempt, "timeout")));
    // One after the other, it would be over six seconds.
    expect(performance.now() - start).toBeLessThan(5000);
    expect(most).toBe(4);
    // Those who waited in vain have not bothered the website.
    expect(requests).toHaveLength(4);
  }, 20_000);
});
