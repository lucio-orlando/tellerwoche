import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { db } from "@/db/client";
import { NotFoundError } from "@/server/errors";
import type { Home } from "./home";

// ---- What the database holds, and of whom

/** Tables that belong to the whole installation. Nothing in them names a household. */
const COMMON = ["__drizzle_migrations", "ai_usage", "rate_limit"];

/** How a table says which household a row belongs to, by the names of its columns. */
function ownerIn(table: string, columns: string[]): string | null {
  if (table === "household") return "t.id";
  if (columns.includes("household_id")) return "t.household_id";
  if (columns.includes("person_id")) return "(select household_id from person where id = t.person_id)";
  if (columns.includes("user_id")) return "(select household_id from person where user_id = t.user_id)";
  return table === "user" ? "(select household_id from person where user_id = t.id)" : null;
}

type Row = { table: string; owner: string | null; row: Record<string, unknown> };

/** All tables but the common ones. A new one is found by itself, or fails here if it names no owner. */
export async function householdTables(): Promise<{ name: string; owner: string }[]> {
  const tables = await db.execute<{ name: string; columns: string[] }>(sql`
    select table_name as name, array_agg(column_name::text) as columns from information_schema.columns
    where table_schema = current_schema() group by table_name order by table_name`);
  return tables.filter(({ name }) => !COMMON.includes(name)).map(({ name, columns }) => {
    const owner = ownerIn(name, columns);
    if (!owner) throw new Error(`Nobody knows which household a row of "${name}" belongs to`);
    return { name, owner };
  });
}

/** All rows of these tables. */
export async function readRows(): Promise<Row[]> {
  const selects = (await householdTables()).map(
    ({ name, owner }) => `select '${name}' as table, ${owner} as owner, to_jsonb(t) as row from "${name}" t`,
  );
  const rows = await db.execute<Row>(sql.raw(`${selects.join(" union all ")} order by 1, 3`));
  return [...rows];
}

/** Everything that this household has no right to change: that of others, and what all of them share. */
export const rowsOutside = async (householdId: string) => (await readRows()).filter(({ owner }) => owner !== householdId);

// ---- What an answer gives away

/** As text, with everything that JSON would leave out. */
export function textOf(answer: unknown): string {
  return JSON.stringify(answer, (_key, value: unknown) => {
    if (value instanceof Map || value instanceof Set) return [...value];
    if (value instanceof Error) return { ...value, name: value.name, message: value.message, cause: value.cause };
    return value;
  }) ?? "";
}

const stringsIn = (value: unknown): string[] =>
  typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(stringsIn) : [];
const isTime = (text: string) => /^\d{4}-\d\d-\d\d/.test(text);

/** Those of these goals that are in an answer. */
export function goalsIn(answer: unknown, goals: number[]): string[] {
  const text = textOf(answer);
  return goals.filter((goal) => new RegExp(`(?<![\\w.])${goal}(?![\\w.])`).test(text)).map(String);
}

/** Finds in an answer what only this household has: its IDs and hashes, its goals, and the word in all of its texts. */
export async function finderOf({ householdId, word, goals }: Pick<Home, "householdId" | "word" | "goals">) {
  const rows = await readRows();
  const elsewhere = new Set(rows.filter(({ owner }) => owner !== householdId).flatMap(({ row }) => stringsIn(row)));
  const own = rows.filter(({ owner }) => owner === householdId).flatMap(({ row }) => stringsIn(row));
  const secrets = [...new Set(own)].filter((text) => text.length >= 20 && !isTime(text) && !elsewhere.has(text));
  return (answer: unknown): string[] => {
    const text = textOf(answer).toLowerCase();
    return [...[word, ...secrets].filter((secret) => text.includes(secret.toLowerCase())), ...goalsIn(answer, Object.values(goals).flat())];
  };
}

// ---- The cases

export type Call = {
  fn: AnyFunction;
  /** What is special about it, if the function is called several times. */
  as: string;
  run: () => Promise<unknown>;
  /** The class of the error that refuses it, or else what it answers. */
  expected: unknown;
};

export function call<F extends AnyFunction>(fn: F, as: string, use: (fn: F) => unknown, expected: unknown = NotFoundError): Call {
  return { fn, as, expected, run: async () => use(fn) };
}

/** The answer or the error, and of a response what a browser gets of it. */
export async function outcomeOf(run: () => Promise<unknown>): Promise<unknown> {
  const answer = await run().catch((error: unknown) => error);
  return answer instanceof Response ? { status: answer.status, body: await answer.text() } : answer;
}

export function expectOutcome(outcome: unknown, expected: unknown) {
  if (typeof expected === "function") expect(outcome).toBeInstanceOf(expected);
  else expect(outcome).toEqual(expected);
}

export const titled = (calls: Call[]) => calls.map((one) => ({ ...one, title: [one.fn.name, one.as].filter(Boolean).join(": ") }));

// ---- Which functions there are

export type AnyFunction = (...args: never[]) => unknown;

const isFunction = (value: unknown): value is AnyFunction =>
  typeof value === "function" && !Function.prototype.toString.call(value).startsWith("class");

const filesBelow = async (folder: string) =>
  (await readdir(folder, { recursive: true })).filter((name) => /\.tsx?$/.test(name)).map((name) => join(folder, name));

const IMPORTS = /^(?:import|export)(?! type)[^;]*?from "([^"]+)"|import\("([^"]+)"\)/gm;

/** Whether a file imports the database, itself or through others. What does not can hold nothing of a household. */
async function reachesData(file: string, seen = new Set<string>()): Promise<boolean> {
  if (seen.has(file)) return false;
  seen.add(file);
  const imports = [...(await readFile(file, "utf8")).matchAll(IMPORTS)].map(([, from, late]) => (from ?? late)!);
  if (imports.some((name) => name.startsWith("@/db/"))) return true;
  const others = imports.flatMap((name) => {
    if (name.endsWith(".json")) return [];
    if (name.startsWith(".")) return `${resolve(dirname(file), name)}.ts`;
    return name.startsWith("@/server/") ? `${resolve("src", name.slice(2))}.ts` : [];
  });
  for (const other of others) if (await reachesData(other, seen)) return true;
  return false;
}

/** The functions that these files export, by "folder/file name". */
async function functionsOf(files: string[]): Promise<Map<string, AnyFunction>> {
  const found = new Map<string, AnyFunction>();
  for (const file of files) {
    const exported: Record<string, unknown> = await import(/* @vite-ignore */ resolve(file));
    const path = file.replace(/^src\/(server\/)?|\.tsx?$/g, "");
    for (const [name, value] of Object.entries(exported)) if (isFunction(value)) found.set(`${path} ${name}`, value);
  }
  return found;
}

async function filter(files: string[], isWanted: (file: string) => Promise<boolean>): Promise<string[]> {
  const wanted = await Promise.all(files.map(isWanted));
  return files.filter((_, i) => wanted[i]);
}

export const serverFunctions = async () => functionsOf(await filter(await filesBelow("src/server"), (file) => reachesData(file)));
export const routes = async () => functionsOf((await filesBelow("src/app")).filter((file) => /\/route\.tsx?$/.test(file)));
/** Also outside of src/app, as every exported function of such a file can be called over the network. */
export const actions = async () =>
  functionsOf(await filter(await filesBelow("src"), async (file) => /^\s*["']use server["']/m.test(await readFile(file, "utf8"))));

/** Fails for a function that is neither tested nor an exception, and for an exception that is out of date. */
export function expectCovered(found: Map<string, AnyFunction>, tested: AnyFunction[], exceptions: string[]) {
  expect(found.size).toBeGreaterThan(5);
  const isTested = new Set<unknown>(tested);
  const open = [...found].filter(([name, value]) => !isTested.has(value) && !exceptions.includes(name)).map(([name]) => name);
  expect(open, "Add these to a table of cases, or to its exceptions with a reason").toEqual([]);
  expect(exceptions.filter((name) => !found.has(name) || isTested.has(found.get(name))), "No exceptions any more").toEqual([]);
}
