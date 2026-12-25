import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { databaseVariables, lastBackupAt } from "@/backup";

let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "backups-"));
});

afterAll(() => rm(folder, { recursive: true, force: true }));

test("the database address is split for the PostgreSQL programs", () => {
  expect(databaseVariables("postgres://meal:p%40ss@db/meal")).toEqual({
    PGHOST: "db",
    PGPORT: "5432",
    PGUSER: "meal",
    PGPASSWORD: "p@ss",
    PGDATABASE: "meal",
  });
});

test.each([
  ["what the script wrote", "2026-12-26T02:00:05Z\n", new Date("2026-12-26T02:00:05Z")],
  ["null for an unreadable time", "yesterday", null],
])("the last good backup is %s", async (_name, written, expected) => {
  await writeFile(join(folder, "last-success"), written);
  expect(await lastBackupAt(folder)).toEqual(expected);
});

test("without a good backup there is no time", async () => {
  expect(await lastBackupAt(join(folder, "missing"))).toBeNull();
});
