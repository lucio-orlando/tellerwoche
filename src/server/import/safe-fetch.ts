import { Resolver } from "node:dns/promises";
import { isIP, isIPv4 } from "node:net";
import { PassThrough, type Readable, type Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createBrotliDecompress, createGunzip } from "node:zlib";
import ipaddr from "ipaddr.js";
import { buildConnector, Client, errors } from "undici";
import { env } from "@/env";
import { createQueue, QueueFullError } from "./queue";

// Members give the server addresses to open, and the server stands inside a home network. Nothing
// here may reach that network, and no answer may keep the server busy or fill its memory.

const TOTAL_MS = 10_000;
/** How long one of several addresses may take to connect before the next one is tried. */
const ADDRESS_MS = 2_000;
/** How long the lookup of our own name may hold up a fetch. */
const OWN_NAME_MS = 2_000;
const MAX_REDIRECTS = 5;
const MAX_URL_LENGTH = 2_048;
const MAX_HEADER_BYTES = 16 * 1024;

const KINDS = {
  html: { accept: "text/html,application/xhtml+xml", type: /^(text\/html|application\/xhtml\+xml)\s*(;|$)/i },
  // Some servers send images as "octet-stream". What an image really is, src/server/import/images.ts decides.
  image: { accept: "image/avif,image/webp,image/png,image/jpeg", type: /^(image\/|application\/octet-stream)/i },
};

const HEADERS = {
  // Many websites refuse everything that does not look like a browser.
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
  "accept-language": "de-CH,de;q=0.9,en;q=0.8",
  "accept-encoding": "gzip, br",
};

/** The server must not open this address. The message leaves out which one it was. */
export class UnsafeUrlError extends Error {
  constructor() {
    super("Unsafe address");
  }
}

/** "blocked": the website refuses us. "network": it cannot be reached or answers nonsense. */
export type FetchFailure = "blocked" | "timeout" | "too_large" | "not_found" | "wrong_type" | "network";

export class FetchFailedError extends Error {
  constructor(readonly reason: FetchFailure) {
    super(`Fetching failed: ${reason}`);
  }
}

export type FetchOptions = { maxBytes: number; accept: keyof typeof KINDS };
export type FetchedPage = { body: Buffer; finalUrl: string; contentType: string };

/** What tests replace. */
export type Network = {
  /** The host under which people reach this app. */
  ownName(): string;
  /** All addresses of a name, old and new format. */
  resolve(hostname: string): Promise<string[]>;
  /** Opens connections to these addresses only, whatever the name leads to by now. */
  connect(addresses: string[]): buildConnector.connector;
};

/** Whether an address is ordinary, public and directly assigned, without another one hidden inside. */
export function isPublicAddress(ip: string): boolean {
  if (!isIP(ip)) return false;
  const address = ipaddr.parse(ip);
  if (address.range() !== "unicast") return false;
  // Only this part of IPv6 is in public use. ipaddr.js calls the rest ordinary, too, for example ::192.168.1.1.
  return address.kind() === "ipv4" || address.match(ipaddr.parseCIDR("2000::/3"));
}

export const connectTo: Network["connect"] = (addresses) =>
  buildConnector({
    lookup: (_hostname, _options, done) => done(null, addresses.map((address) => ({ address, family: isIP(address) }))),
    autoSelectFamily: true,
    autoSelectFamilyAttemptTimeout: ADDRESS_MS,
    allowH2: false,
  });

/** Asks the name servers directly. The system's own lookup would block a thread for as long as they stall. */
export async function resolve(hostname: string): Promise<string[]> {
  const resolver = new Resolver({ timeout: 2_000, tries: 2 });
  const [v4, v6] = await Promise.allSettled([resolver.resolve4(hostname), resolver.resolve6(hostname)]);
  if (v4.status === "rejected") throw v4.reason;
  return [...v4.value, ...(v6.status === "fulfilled" ? v6.value : [])];
}

/** Opens a page or an image on the public internet, for a member. */
export const safeFetch = createSafeFetch({ ownName: () => new URL(env.APP_URL).hostname, resolve, connect: connectTo });

/** What stays the same during one fetch, through all redirects. */
type Visit = { network: Network; options: FetchOptions; signal: AbortSignal; ownAddresses: Promise<string[]> };

export function createSafeFetch(network: Network, totalMs = TOTAL_MS) {
  const inTurn = createQueue({ atOnce: 4, waiting: 50 });
  return async (url: string, options: FetchOptions): Promise<FetchedPage> => {
    const start = parseUrl(url);
    // The time includes waiting, so everybody gets an answer in time, even behind slow websites.
    const signal = AbortSignal.timeout(totalMs);
    try {
      return await inTurn(async () => {
        signal.throwIfAborted();
        return followRedirects(start, { network, options, signal, ownAddresses: ownAddresses(network) });
      });
    } catch (error) {
      throw asFailure(error, signal);
    }
  };
}

async function followRedirects(start: URL, visit: Visit): Promise<FetchedPage> {
  let url = start;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const answer = await request(url, visit);
    if (!("location" in answer)) return answer;
    const next = parseUrl(answer.location, url);
    if (url.protocol === "https:" && next.protocol === "http:") throw new UnsafeUrlError();
    url = next;
  }
  throw new FetchFailedError("network");
}

async function request(url: URL, visit: Visit): Promise<FetchedPage | { location: string }> {
  const { network, signal } = visit;
  const { maxBytes, accept } = visit.options;
  const addresses = await orAborted(checkedAddresses(url.hostname, visit), signal);
  // A client of its own for every request: a kept connection would skip the check.
  const client = new Client(url.origin, {
    connect: network.connect(addresses),
    maxHeaderSize: MAX_HEADER_BYTES,
    maxResponseSize: maxBytes,
  });
  try {
    const { statusCode, headers, body } = await client.request({
      method: "GET",
      path: url.pathname + url.search,
      headers: { ...HEADERS, accept: KINDS[accept].accept },
      signal,
    });
    // Whatever is not read ends with an error when the client closes.
    body.on("error", () => {});
    const location = headerText(headers.location);
    // Headers arrive as Latin-1, but unencoded umlauts in them are usually UTF-8.
    if (isRedirect(statusCode) && location) return { location: Buffer.from(location, "latin1").toString() };
    if (statusCode !== 200) throw new FetchFailedError(reasonOf(statusCode));
    const contentType = headerText(headers["content-type"]);
    if (!KINDS[accept].type.test(contentType)) throw new FetchFailedError("wrong_type");
    const unpack = unpacker(headerText(headers["content-encoding"]));
    return { body: await readBody(body, unpack, maxBytes, signal), finalUrl: url.href, contentType };
  } finally {
    await client.destroy();
  }
}

/** Refuses everything but ordinary websites. The addresses behind a name are checked later. */
function parseUrl(input: string, base?: URL): URL {
  const url = input.length <= MAX_URL_LENGTH ? URL.parse(input, base) : null;
  const isWebsite =
    url &&
    (url.protocol === "http:" || url.protocol === "https:") &&
    ["", "80", "443"].includes(url.port) &&
    !url.username &&
    !url.password &&
    !/(^|\.)localhost\.?$/.test(url.hostname);
  if (!isWebsite) throw new UnsafeUrlError();
  url.hash = "";
  return url;
}

/**
 * The addresses to connect to. One bad address is enough to refuse the name. Only IPv4 is used, as
 * devices at home often have public IPv6 addresses, which no list can tell from a website's.
 */
async function checkedAddresses(hostname: string, visit: Visit): Promise<string[]> {
  const [addresses, own] = await Promise.all([addressesOf(hostname, visit.network), visit.ownAddresses]);
  if (!addresses.every((address) => isPublicAddress(address) && !own.includes(address))) throw new UnsafeUrlError();
  const usable = addresses.filter((address) => isIPv4(address));
  if (usable.length === 0) throw new FetchFailedError("network");
  return usable;
}

/** A host in a URL is a name, or an address, which has brackets in the new format. */
async function addressesOf(hostname: string, network: Network): Promise<string[]> {
  const host = hostname.replace(/^\[|\]$/g, "");
  return isIP(host) ? [host] : network.resolve(host);
}

/**
 * The public addresses of the home, where the router may answer devices inside with pages that
 * nobody outside gets. Behind a tunnel or a CDN, our name leads there instead, and the address of
 * the home stays unknown. None if the lookup fails, as that must not stop imports.
 */
function ownAddresses(network: Network): Promise<string[]> {
  const tooLate = new Promise<string[]>((resolve) => setTimeout(resolve, OWN_NAME_MS, []).unref());
  return Promise.race([addressesOf(network.ownName(), network).catch(() => []), tooLate]);
}

/** Only what we asked for, and one layer of it. */
function unpacker(encoding: string): Transform {
  switch (encoding.trim().toLowerCase()) {
    case "":
    case "identity":
      return new PassThrough();
    case "gzip":
    case "x-gzip":
      return createGunzip();
    case "br":
      return createBrotliDecompress();
    default:
      throw new FetchFailedError("wrong_type");
  }
}

/** Counts what is left after unpacking. One growing buffer, as millions of tiny pieces would need far more memory. */
async function readBody(source: Readable, unpack: Transform, maxBytes: number, signal: AbortSignal): Promise<Buffer> {
  let buffer = Buffer.alloc(Math.min(maxBytes, 64 * 1024));
  let size = 0;
  const collect = async (chunks: AsyncIterable<Buffer>) => {
    for await (const chunk of chunks) {
      const newSize = size + chunk.length;
      if (newSize > maxBytes) throw new FetchFailedError("too_large");
      if (newSize > buffer.length) {
        buffer = Buffer.concat([buffer], Math.min(maxBytes, Math.max(newSize, 2 * buffer.length)));
      }
      size += chunk.copy(buffer, size);
    }
  };
  await pipeline(source, unpack, collect, { signal });
  return buffer.subarray(0, size);
}

const headerText = (value: string | string[] | undefined) => [value ?? ""].flat().join(", ");

const isRedirect = (status: number) => [301, 302, 303, 307, 308].includes(status);

function reasonOf(status: number): FetchFailure {
  if (status === 404 || status === 410) return "not_found";
  return [401, 403, 429, 451].includes(status) ? "blocked" : "network";
}

/** For work that cannot be stopped: its result is ignored if it comes too late. */
function orAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    work.then(resolve, reject);
  });
}

/** Leaves out the original error, whose message can name hosts and addresses. */
function asFailure(error: unknown, signal: AbortSignal): unknown {
  if (error instanceof UnsafeUrlError || error instanceof FetchFailedError) return error;
  if (signal.aborted || error instanceof QueueFullError) return new FetchFailedError("timeout");
  if (error instanceof errors.ResponseExceededMaxSizeError) return new FetchFailedError("too_large");
  // Errors of the network, TLS and unpacking all have a code. Without one, it is a mistake of ours.
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  if (typeof code !== "string") return error;
  return new FetchFailedError(code === "ENOTFOUND" || code === "ENODATA" ? "not_found" : "network");
}
