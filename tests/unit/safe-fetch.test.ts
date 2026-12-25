import { describe, expect, test, vi } from "vitest";
import { createSafeFetch, isPublicAddress, UnsafeUrlError } from "@/server/import/safe-fetch";

describe("isPublicAddress", () => {
  test.each([
    "0.0.0.0",
    "10.0.0.5",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.1",
    "192.0.2.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.19.255.255",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "240.0.0.1",
    "255.255.255.255",
  ])("refuses %s", (address) => expect(isPublicAddress(address)).toBe(false));

  test.each([
    ["unspecified", "::"],
    ["loopback", "::1"],
    ["link-local", "fe80::1"],
    ["link-local with a zone", "fe80::1%eth0"],
    ["unique local", "fd00::1"],
    ["old site-local", "fec0::1"],
    ["multicast", "ff02::1"],
    ["documentation", "2001:db8::1"],
    ["newer documentation", "3fff::1"],
    ["discard", "100::1"],
    ["mapped IPv4", "::ffff:192.168.1.1"],
    ["mapped IPv4, even a public one", "::ffff:1.1.1.1"],
    ["mapped IPv4, in hexadecimal", "::ffff:c0a8:101"],
    ["translated IPv4", "::ffff:0:192.168.1.1"],
    ["IPv4-compatible", "::192.168.1.1"],
    ["IPv4-compatible, loopback", "::7f00:1"],
    ["NAT64", "64:ff9b::192.168.1.1"],
    ["local NAT64", "64:ff9b:1::192.168.1.1"],
    ["6to4", "2002:c0a8:101::1"],
    ["Teredo", "2001:0:c0a8:101::1"],
    ["not assigned to anyone", "4000::1"],
  ])("refuses IPv6: %s", (_name, address) => expect(isPublicAddress(address)).toBe(false));

  test.each(["", "example.com", "1.1.1", "2130706433", "0x7f.0.0.1", "010.0.0.1", "1.1.1.1:80", " 1.1.1.1"])(
    "refuses what is no plain address: %j",
    (address) => expect(isPublicAddress(address)).toBe(false),
  );

  test.each(["1.1.1.1", "172.15.0.1", "172.32.0.1", "2606:4700:4700::1111"])("accepts %s", (address) =>
    expect(isPublicAddress(address)).toBe(true),
  );
});

describe("addresses the server never opens", () => {
  const ownName = () => "tellerwoche.example";
  test.each([
    "file:///etc/passwd",
    "ftp://example.com/",
    "data:text/html,hello",
    "example.com/no-scheme",
    "not a link",
    "",
    "http://user:pw@example.com",
    "http://user@example.com",
    "http://example.com:8080",
    "https://example.com:22",
    "http://localhost",
    "http://LOCALHOST",
    "http://localhost.",
    "http://app.localhost",
    "http://127.0.0.1",
    "http://127.1",
    "http://2130706433",
    "http://0x7f000001",
    "http://0177.0.0.1",
    "http://１２７.0.0.1",
    "http://192.168.1.1",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]",
    "http://[::ffff:192.168.1.1]",
    "http://[::ffff:c0a8:101]",
    "http://[64:ff9b::c0a8:101]",
    `http://example.com/${"a".repeat(2100)}`,
  ])("%s", async (url) => {
    const connect = vi.fn();
    // The name itself would lead to a public address.
    const safeFetch = createSafeFetch({ resolve: async () => ["93.184.215.14"], connect, ownName });
    await expect(safeFetch(url, { maxBytes: 1000, accept: "html" })).rejects.toThrow(UnsafeUrlError);
    expect(connect).not.toHaveBeenCalled();
  });

  test.each([
    ["a private address", ["192.168.1.1"]],
    ["a public and a private address", ["93.184.215.14", "10.0.0.5"]],
    ["a private address in the newer format", ["93.184.215.14", "fd00::1"]],
    ["an address inside another", ["::ffff:10.0.0.5"]],
  ])("a public name with %s", async (_name, addresses) => {
    const connect = vi.fn();
    const safeFetch = createSafeFetch({ resolve: async () => addresses, connect, ownName });
    const attempt = safeFetch("https://recipes.example/", { maxBytes: 1000, accept: "html" });
    await expect(attempt).rejects.toThrow(UnsafeUrlError);
    // The message may reach a screen or a log.
    await expect(attempt).rejects.toThrow(/^Unsafe address$/);
    expect(connect).not.toHaveBeenCalled();
  });
});
