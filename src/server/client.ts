import ipaddr from "ipaddr.js";
import { env } from "@/env";

/** Where a request comes from. The address is null if no trusted proxy reported one. */
export type Client = { address: string | null; userAgent: string | null };

export const UNKNOWN_CLIENT: Client = { address: null, userAgent: null };

type Address = ipaddr.IPv4 | ipaddr.IPv6;

export function clientOf(headers: Headers): Client {
  return { address: clientAddress(headers), userAgent: headers.get("user-agent")?.slice(0, 300) ?? null };
}

/**
 * Reads X-Forwarded-For from the right, where proxies append, and takes the first address that is
 * not a trusted proxy. Everything to its left may be invented. Without trusted proxies the header
 * is ignored: anyone could have written it, and Next.js does not hand on the connection's address.
 */
function clientAddress(headers: Headers): string | null {
  if (env.TRUSTED_PROXIES.length === 0) return null;
  const trusted = env.TRUSTED_PROXIES.map(parseRange);
  for (const entry of (headers.get("x-forwarded-for") ?? "").split(",").reverse()) {
    const address = parseAddress(entry.trim());
    if (!address) return null;
    if (trusted.some(([network, bits]) => address.kind() === network.kind() && address.match(network, bits))) continue;
    // One IPv6 connection usually has a whole /64 to choose addresses from.
    return address.kind() === "ipv4"
      ? address.toString()
      : `${ipaddr.IPv6.networkAddressFromCIDR(`${address.toString()}/64`).toString()}/64`;
  }
  return null;
}

/** The /48 around an IPv6 client. A single line can have all 65536 networks in it. */
export function networkAround(address: string): string | null {
  if (!address.includes(":")) return null;
  return `${ipaddr.IPv6.networkAddressFromCIDR(address.replace(/\/\d+$/, "/48")).toString()}/48`;
}

function parseAddress(value: string): Address | null {
  const valid = ipaddr.IPv4.isValidFourPartDecimal(value) || ipaddr.IPv6.isValid(value);
  // `process` turns ::ffff:192.0.2.1 into 192.0.2.1.
  return valid ? ipaddr.process(value) : null;
}

function parseRange(entry: string): [Address, number] {
  if (entry.includes("/")) return ipaddr.parseCIDR(entry);
  const address = ipaddr.process(entry);
  return [address, address.kind() === "ipv4" ? 32 : 128];
}
