import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { readLastBackup } from "@/last-backup";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "backups-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

test("the script writes when the last good backup was started", async () => {
  await writeFile(join(folder, "last-success"), "2026-12-26T02:00:05Z\n");
  expect(await readLastBackup(folder)).toEqual({ state: "made", at: new Date("2026-12-26T02:00:05Z") });
});

test("a folder without that file has seen no good backup yet", async () => {
  const empty = join(folder, "empty");
  await mkdir(empty);
  expect(await readLastBackup(empty)).toEqual({ state: "none" });
});

test("nobody can tell without the folder, or if the time is not readable", async () => {
  expect(await readLastBackup(join(folder, "missing"))).toEqual({ state: "unknown" });
  await writeFile(join(folder, "last-success"), "yesterday");
  expect(await readLastBackup(folder)).toEqual({ state: "unknown" });
  await writeFile(join(folder, "last-success"), "");
  expect(await readLastBackup(folder)).toEqual({ state: "unknown" });
});

test.skipIf(process.getuid?.() === 0)("nobody can tell if the folder or the file is closed to the app", async () => {
  const closed = join(folder, "closed");
  await mkdir(closed);
  await writeFile(join(closed, "last-success"), "2026-12-26T02:00:05Z\n");
  await chmod(join(closed, "last-success"), 0);
  expect(await readLastBackup(closed)).toEqual({ state: "unknown" });
  await chmod(closed, 0);
  expect(await readLastBackup(closed)).toEqual({ state: "unknown" });
  await chmod(closed, 0o700);
});
