import { describe, expect, test, vi } from "vitest";
import { parseDatabaseEnv, parseEnv } from "@/env";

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
      AI_MODEL: "claude-haiku-5-5",
      AI_MONTHLY_LIMIT_USD: 2,
      AI_DAILY_REQUESTS: 30,
      DATA_DIR: "/data",
    });
  });

  test("treats blank values as unset", () => {
    const names = ["ANTHROPIC_API_KEY", "AI_MODEL", "AI_MONTHLY_LIMIT_USD", "AI_DAILY_REQUESTS", "DATA_DIR"];
    const blank = Object.fromEntries(names.map((name) => [name, ""]));
    const env = parseEnv({ ...valid, ...blank, TRUSTED_PROXIES: "" });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.AI_MODEL).toBe("claude-haiku-5-5");
    expect(env.AI_MONTHLY_LIMIT_USD).toBe(2);
    expect(env.AI_DAILY_REQUESTS).toBe(30);
    expect(env.DATA_DIR).toBe("/data");
    expect(env.TRUSTED_PROXIES).toEqual([]);
  });

  test.each(["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"])("accepts the model %s", (model) => {
    expect(parseEnv({ ...valid, AI_MODEL: model }).AI_MODEL).toBe(model);
  });

  test.each(["claude-fable-5-2", "claude-haiku-5-5-20260101", "toString"])(
    "rejects the model %s, whose price is unknown, and names the others",
    (model) => {
      expect(() => parseEnv({ ...valid, AI_MODEL: model })).toThrow(
        /AI_MODEL: .*claude-haiku-5-5.*claude-sonnet-5-6.*claude-opus-5-6/,
      );
    },
  );

  test("the limits for the AI can be lowered", () => {
    const env = parseEnv({ ...valid, AI_MONTHLY_LIMIT_USD: "0.5", AI_DAILY_REQUESTS: "5" });
    expect(env.AI_MONTHLY_LIMIT_USD).toBe(0.5);
    expect(env.AI_DAILY_REQUESTS).toBe(5);
  });

  test.each([
    ["claude-haiku-5-5", "0.018"],
    ["claude-sonnet-5-6", "0.36"],
    ["claude-opus-5-6", "0.72"],
  ])("the monthly limit must have room for the dearest request to %s", (model, cost) => {
    const settings = { ...valid, AI_MODEL: model };
    expect(parseEnv({ ...settings, AI_MONTHLY_LIMIT_USD: cost }).AI_MONTHLY_LIMIT_USD).toBe(Number(cost));
    const less = String(Number(cost) - 0.001);
    expect(() => parseEnv({ ...settings, AI_MONTHLY_LIMIT_USD: less })).toThrow(
      `AI_MONTHLY_LIMIT_USD: ${less} US dollars are too little for one request to ${model}, which can cost ${cost}`,
    );
  });

  test.each([
    ["AI_MONTHLY_LIMIT_USD", "2.01", "at most 2"],
    ["AI_MONTHLY_LIMIT_USD", "1e9", "at most 2"],
    ["AI_MONTHLY_LIMIT_USD", "Infinity", ""],
    ["AI_MONTHLY_LIMIT_USD", "0", "leave ANTHROPIC_API_KEY empty"],
    ["AI_MONTHLY_LIMIT_USD", "-1", "leave ANTHROPIC_API_KEY empty"],
    ["AI_MONTHLY_LIMIT_USD", "2 USD", ""],
    ["AI_DAILY_REQUESTS", "31", "at most 30"],
    ["AI_DAILY_REQUESTS", "0", "leave ANTHROPIC_API_KEY empty"],
    ["AI_DAILY_REQUESTS", "1.5", ""],
  ])("rejects %s=%s", (name, value, hint) => {
    expect(() => parseEnv({ ...valid, [name]: value })).toThrow(new RegExp(`${name}: .*${hint}`));
  });

  test.each(["sk-ant-geheim\n", "sk-ant geheim", "“sk-ant-geheim”"])(
    "rejects an API key that cannot be one, without repeating it",
    (key) => {
      expect(() => parseEnv({ ...valid, ANTHROPIC_API_KEY: key })).toThrow(
        expect.objectContaining({ message: expect.stringMatching(/^Invalid settings\. ANTHROPIC_API_KEY: (?!.*geheim)/) }),
      );
    },
  );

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

  test("the setup token is optional, but not short", () => {
    expect(parseEnv({ ...valid, SETUP_TOKEN: "" }).SETUP_TOKEN).toBeUndefined();
    expect(() => parseEnv({ ...valid, SETUP_TOKEN: "s".repeat(31) })).toThrow(/SETUP_TOKEN/);
  });

  test.each(["DATABASE_URL", "APP_URL", "AUTH_SECRET"])("requires %s", (key) => {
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

  test("the key for backups is optional, and has to be a public one", () => {
    const publicKey = `age1${"q".repeat(58)}`;
    expect(parseEnv({ ...valid, BACKUP_PUBLIC_KEY: publicKey }).BACKUP_PUBLIC_KEY).toBe(publicKey);
    expect(parseEnv({ ...valid, BACKUP_PUBLIC_KEY: "" }).BACKUP_PUBLIC_KEY).toBeUndefined();
    expect(() => parseEnv({ ...valid, BACKUP_PUBLIC_KEY: publicKey.slice(1) })).toThrow(/BACKUP_PUBLIC_KEY/);
  });

  test("a private key in place of the public one is not repeated", () => {
    expect(() => parseEnv({ ...valid, BACKUP_PUBLIC_KEY: `AGE-SECRET-KEY-1${"Q".repeat(58)}` })).toThrow(
      expect.objectContaining({ message: expect.stringMatching(/^Invalid settings\. BACKUP_PUBLIC_KEY: (?!.*QQ)/) }),
    );
  });

  describe("the mail server", () => {
    const parsed = (SMTP_URL: string, MAIL_FROM = "essen@example.ch") => parseEnv({ ...valid, SMTP_URL, MAIL_FROM }).SMTP_URL;

    test("is optional", () => {
      expect(parsed("", "")).toBeUndefined();
    });

    test("comes with its account, in which special characters are written as in any address", () => {
      expect(parsed("smtps://anna%40example.ch:p%23s%2Fs@mail.example.ch")).toEqual({
        host: "mail.example.ch",
        port: 465,
        isEncrypted: true,
        mayBeOpen: false,
        account: { user: "anna@example.ch", pass: "p#s/s" },
      });
      expect(parsed("smtp://anna:secret@mail.example.ch:2525")).toMatchObject({ port: 2525, isEncrypted: false, mayBeOpen: false });
      expect(parsed("smtp://mail.example.ch/")).toMatchObject({ port: 587, account: undefined });
    });

    test("may only go without encryption on this computer", () => {
      expect(parsed("smtp://localhost:1025")).toMatchObject({ mayBeOpen: true });
      expect(parsed("smtp://127.0.0.1:1025")).toMatchObject({ mayBeOpen: true });
      expect(parsed("smtp://localhost.example.ch")).toMatchObject({ mayBeOpen: false });
    });

    test.each([
      "https://anna:TopSecret@mail.example.ch",
      "smtps://anna:TopSecret@mail.example.ch/inbox",
      "smtps://anna:TopSecret@mail.example.ch?tls=no",
      "smtps://anna:Top#Secret@mail.example.ch",
      "smtps://anna:TopSecret%zz@mail.example.ch",
      "smtps://:TopSecret@mail.example.ch",
      "TopSecret",
    ])("a faulty one is refused without repeating it: %s", (written) => {
      expect(() => parsed(written)).toThrow(/SMTP_URL/);
      expect(() => parsed(written)).not.toThrow(/Secret/);
    });

    test("needs a sender, and the other way round", () => {
      expect(() => parsed("smtps://mail.example.ch", "")).toThrow("MAIL_FROM: is missing");
      expect(() => parsed("", "essen@example.ch")).toThrow("SMTP_URL: is missing");
      expect(() => parsed("smtps://mail.example.ch", "Essen <essen@example.ch>")).toThrow(/MAIL_FROM/);
    });
  });

  test("does not repeat secret values in the error", () => {
    expect(() => parseEnv({ ...valid, AUTH_SECRET: "hunter2" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("hunter2") }),
    );
  });
});

test("what prepares the database needs no other setting", () => {
  const { DATABASE_URL } = valid;
  expect(parseDatabaseEnv({ DATABASE_URL, DATA_DIR: "" })).toEqual({ DATABASE_URL, DATA_DIR: "/data" });
  expect(() => parseDatabaseEnv({ ...valid, DATABASE_URL: "" })).toThrow(/DATABASE_URL/);
});

test("without the other settings, the database can be used and nothing else", async () => {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", valid.DATABASE_URL);
  for (const name of ["APP_URL", "AUTH_SECRET", "SETUP_TOKEN"]) vi.stubEnv(name, "");
  const { env } = await import("@/env");
  expect(env.DATABASE_URL).toBe(valid.DATABASE_URL);
  expect(() => env.AUTH_SECRET).toThrow(/AUTH_SECRET/);
  expect(() => env.TRUSTED_PROXIES).toThrow(/APP_URL/);
  vi.unstubAllEnvs();
});

test("settings are only read when first used", async () => {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "");
  const { env } = await import("@/env");
  expect(() => env.DATABASE_URL).toThrow(/DATABASE_URL/);
  vi.unstubAllEnvs();
});
