import { describe, expect, test, vi } from "vitest";
import { parseEnv } from "@/env";

const valid = {
  DATABASE_URL: "postgres://user:password@localhost:5432/meal",
  APP_URL: "https://essen.example.ch",
  AUTH_SECRET: "a".repeat(32),
  SETUP_TOKEN: "s".repeat(32),
};

describe("parseEnv", () => {
  test("applies defaults", () => {
    expect(parseEnv(valid)).toEqual({
      ...valid,
      TRUSTED_PROXIES: [],
      AI_MODEL: "claude-opus-5-6",
      DATA_DIR: "/data",
    });
  });

  test("treats blank values as unset", () => {
    const env = parseEnv({ ...valid, ANTHROPIC_API_KEY: "", AI_MODEL: "", DATA_DIR: "", TRUSTED_PROXIES: "" });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.AI_MODEL).toBe("claude-opus-5-6");
    expect(env.DATA_DIR).toBe("/data");
    expect(env.TRUSTED_PROXIES).toEqual([]);
  });

  test("splits trusted proxies at commas", () => {
    const env = parseEnv({ ...valid, TRUSTED_PROXIES: "10.0.0.1, 172.16.0.0/12," });
    expect(env.TRUSTED_PROXIES).toEqual(["10.0.0.1", "172.16.0.0/12"]);
  });

  test.each(["proxy", "10.0.0.0/33", "10.0.0.1/", "10.0.0"])("rejects the trusted proxy %s", (entry) => {
    expect(() => parseEnv({ ...valid, TRUSTED_PROXIES: `10.0.0.1,${entry}` })).toThrow(/TRUSTED_PROXIES/);
  });

  test("accepts IPv6 trusted proxies", () => {
    expect(parseEnv({ ...valid, TRUSTED_PROXIES: "::1,fd00::/8" }).TRUSTED_PROXIES).toEqual(["::1", "fd00::/8"]);
  });

  test("rejects a short auth secret", () => {
    expect(() => parseEnv({ ...valid, AUTH_SECRET: "short" })).toThrow(/AUTH_SECRET/);
  });

  test("the previous auth secret is optional, but not short", () => {
    expect(parseEnv({ ...valid, AUTH_SECRET_PREVIOUS: "" }).AUTH_SECRET_PREVIOUS).toBeUndefined();
    expect(() => parseEnv({ ...valid, AUTH_SECRET_PREVIOUS: "short" })).toThrow(/AUTH_SECRET_PREVIOUS/);
  });

  test("rejects a short setup token", () => {
    expect(() => parseEnv({ ...valid, SETUP_TOKEN: "s".repeat(31) })).toThrow(/SETUP_TOKEN/);
  });

  test.each(["DATABASE_URL", "APP_URL", "AUTH_SECRET", "SETUP_TOKEN"])("requires %s", (key) => {
    expect(() => parseEnv({ ...valid, [key]: undefined })).toThrow(new RegExp(key));
  });

  test("rejects an app address that is not http or https", () => {
    expect(() => parseEnv({ ...valid, APP_URL: "essen.example.ch" })).toThrow(/APP_URL/);
  });

  test.each(["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000", "http://essen.localhost"])(
    "accepts %s, which never leaves this computer",
    (url) => {
      expect(parseEnv({ ...valid, APP_URL: url }).APP_URL).toBe(url);
    },
  );

  test.each(["http://192.168.1.20:3000", "http://essen.example.ch", "http://localhost.example.ch", "http://127.0.0.2"])(
    "rejects %s, where others could read the login cookies",
    (url) => {
      expect(() => parseEnv({ ...valid, APP_URL: url })).toThrow(/APP_URL: .*https/);
    },
  );

  test.each([
    ["HTTPS://Essen.Example.ch", "https://essen.example.ch"],
    ["https://essen.example.ch/", "https://essen.example.ch"],
    ["https://essen.example.ch:443", "https://essen.example.ch"],
    ["https://essen.example.ch:8443", "https://essen.example.ch:8443"],
    ["HTTP://LOCALHOST:3000/", "http://localhost:3000"],
    ["http://0x7f.1:3000", "http://127.0.0.1:3000"],
  ])("reads %s as %s", (written, origin) => {
    expect(parseEnv({ ...valid, APP_URL: written }).APP_URL).toBe(origin);
  });

  test.each([
    "HTTP://192.168.1.20:3000",
    "Http://essen.example.ch",
    "hTTp:essen.example.ch",
    "ftp://essen.example.ch",
    "javascript:alert(1)",
    "https://anna:geheim@essen.example.ch",
    "https://anna@essen.example.ch",
    "http://localhost@essen.example.ch",
    "https://essen.example.ch/app",
    "https://essen.example.ch/?a=1",
    "https://essen.example.ch/#a",
  ])("rejects the app address %s without repeating it", (url) => {
    expect(() => parseEnv({ ...valid, APP_URL: url })).toThrow(
      expect.objectContaining({ message: expect.stringMatching(/^Invalid settings\. APP_URL: (?!.*(essen|geheim))/) }),
    );
  });

  test("does not repeat secret values in the error", () => {
    expect(() => parseEnv({ ...valid, AUTH_SECRET: "hunter2" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("hunter2") }),
    );
  });
});

test("settings are only read when first used", async () => {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "");
  const { env } = await import("@/env");
  expect(() => env.DATABASE_URL).toThrow(/DATABASE_URL/);
  vi.unstubAllEnvs();
});
