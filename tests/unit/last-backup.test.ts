import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { LastBackup } from "@/domain/backup-schedule";
import { readLastBackup, readSharedLastBackup, shareLastBackup } from "@/last-backup";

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

test.each<LastBackup>([{ state: "made", at: new Date("2026-12-26T02:00:05Z") }, { state: "none" }])(
  "the app learns from the backup service that the state is $state",
  async (last) => {
    const shared = await mkdtemp(join(folder, "shared-"));
    await shareLastBackup({ state: "made", at: new Date("2026-12-01T02:00:05Z") }, shared);
    await shareLastBackup(last, shared);
    expect(await readSharedLastBackup(shared)).toEqual(last);
    // Nothing else, not even an unfinished note, is left for the app to see.
    expect(await readdir(shared)).toEqual(["last-backup"]);
  },
);

test("a backup service that cannot look any more leaves what was known, so that it gets old", async () => {
  const shared = await mkdtemp(join(folder, "shared-"));
  await shareLastBackup({ state: "unknown" }, shared);
  expect(await readSharedLastBackup(shared)).toEqual({ state: "unknown" });
  const last: LastBackup = { state: "made", at: new Date("2026-12-01T02:00:05Z") };
  await shareLastBackup(last, shared);
  await shareLastBackup({ state: "unknown" }, shared);
  expect(await readSharedLastBackup(shared)).toEqual(last);
});

test("nobody can tell before the backup service has said anything, or if it is not readable", async () => {
  const shared = await mkdtemp(join(folder, "shared-"));
  expect(await readSharedLastBackup(shared)).toEqual({ state: "unknown" });
  expect(await readSharedLastBackup(join(shared, "missing"))).toEqual({ state: "unknown" });
  await writeFile(join(shared, "last-backup"), "yesterday");
  expect(await readSharedLastBackup(shared)).toEqual({ state: "unknown" });
});
