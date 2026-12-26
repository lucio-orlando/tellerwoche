// The backup service: makes a backup every night at three o'clock, or as soon as possible afterwards.
import { setTimeout } from "node:timers/promises";
import { runBackup } from "@/backup";
import { isBackupDue } from "@/domain/backup-schedule";
import { readLastBackup, shareLastBackup } from "@/last-backup";

const MINUTE_MS = 60 * 1000;

let nextAttempt = 0;
let shared: string | undefined;

// Looking at the clock every minute also works after the computer was asleep or its clock was set.
for (;;) {
  const last = await readLastBackup();
  if (isBackupDue(last.state === "made" ? last.at : null, new Date()) && performance.now() >= nextAttempt) {
    try {
      await runBackup();
    } catch (error) {
      console.error(messageOf(error), "- next attempt in one hour");
      nextAttempt = performance.now() + 60 * MINUTE_MS;
    }
  }
  await tellApp();
  await setTimeout(MINUTE_MS);
}

/** Also about backups made by hand or before an update. A note that cannot be written must not stop the next backup. */
async function tellApp(): Promise<void> {
  const last = await readLastBackup();
  const now = JSON.stringify(last);
  if (now === shared) return;
  try {
    await shareLastBackup(last);
    shared = now;
  } catch (error) {
    console.error("The app cannot be told about the last backup:", messageOf(error));
  }
}

function messageOf(error: unknown): unknown {
  return error instanceof Error ? error.message : error;
}
