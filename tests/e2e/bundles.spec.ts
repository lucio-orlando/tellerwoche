import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { env } from "@/env";
import config from "../../next.config";
import { secretSettings } from "./server-log";

// Everybody can download what is in .next/static, also without a login.

const read = async (folder: string, isWanted: RegExp) => {
  const names = (await readdir(folder, { recursive: true })).filter((name) => isWanted.test(name));
  return new Map(await Promise.all(names.map(async (name) => [name, await readFile(join(folder, name), "utf8")] as const)));
};
/** Pictures and fonts hold no code. */
const forBrowsers = () => read(".next/static", /^(?!.*\.(png|ico|svg|woff2)$).*\.\w+$/);

/** The names of the files that hold any of these texts, with the text. */
const findIn = (files: Map<string, string>, texts: string[]) =>
  [...files].flatMap(([name, code]) => texts.filter((text) => code.includes(text)).map((text) => `${name}: ${text}`));

test("no setting of the server is in what browsers download, neither its name nor its value", async () => {
  const names = Object.keys(env);
  expect(names).toContain("AUTH_SECRET");
  // The app is built without settings. Whoever has some around while building must not find them in there either.
  const values = names.flatMap((name) => process.env[name] ?? []).filter((value) => value.length >= 8);
  const files = await forBrowsers();
  expect(files.size).toBeGreaterThan(5);
  expect(findIn(files, [...names, ...values, "ANTHROPIC", "anthropic", "postgres://", "postgresql://", "sk-ant"])).toEqual([]);
});

/** Whoever sees these learns nothing that helps them. */
const HARMLESS = ["APP_URL", "TRUSTED_PROXIES", "AI_MODEL", "AI_MONTHLY_LIMIT_USD", "AI_DAILY_REQUESTS", "DATA_DIR", "MAIL_FROM", "BACKUP_PUBLIC_KEY"];

test("of every setting, somebody has said whether it is secret", () => {
  expect(
    Object.keys(env).filter((name) => !(name in secretSettings()) && !HARMLESS.includes(name)),
    "Could somebody do anything with its value? Then add it to `secretSettings`, and all pages and the log are searched for it. If not, to HARMLESS",
  ).toEqual([]);
});

test("the build is told no values for what browsers download", () => {
  expect(config.env).toBeUndefined();
  expect(config.compiler?.define).toBeUndefined();
});

/**
 * Sentences and names of columns in the server's own code. Everything that reaches the database brings such names
 * along. Single words such as "content-type" are in every library too.
 */
async function textsOfTheServer(): Promise<string[]> {
  const sources = await read("src", /\.tsx?$/);
  const isServer = (name: string) => /^(server|db)\//.test(name);
  const others = [...sources].filter(([name]) => !isServer(name)).map(([, code]) => code).join();
  const code = [...sources].filter(([name]) => isServer(name)).map(([, text]) => text.replace(/^import[^;]*;|^\s*(\/\/|\/?\*).*$/gm, "")).join("\n");
  const texts = [...code.matchAll(/"([a-z]+(?:_[a-z]+)+|[^"\\\n]* [^"\\\n]*)"/g)].map(([, text]) => text!);
  return [...new Set(texts)].filter((text) => text.length >= (text.includes(" ") ? 20 : 10) && !others.includes(text));
}

test("no code of the server is in what browsers download", async () => {
  const texts = await textsOfTheServer();
  const onServer = findIn(await read(".next/server", /\.js$/), texts);
  // They survive the build, so they would be found.
  expect(new Set(onServer.map((found) => found.split(": ")[1])).size).toBeGreaterThan(100);
  expect(findIn(await forBrowsers(), texts)).toEqual([]);
});

test("browsers get no source maps", async () => {
  const files = await forBrowsers();
  expect([...files.keys()].filter((name) => name.endsWith(".map"))).toEqual([]);
  expect(findIn(files, ["sourceMappingURL"])).toEqual([]);
});
