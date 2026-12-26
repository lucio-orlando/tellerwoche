// The backup service: makes a backup every night at three o'clock, or as soon as possible afterwards.
import { setTimeout } from "node:timers/promises";
import { runBackup } from "@/backup";
import { isBackupDue } from "@/domain/backup-schedule";
import { readLastBackup } from "@/last-backup";

const MINUTE_MS = 60 * 1000;

// Looking at the clock every minute also works after the computer was asleep or its clock was set.
for (;;) {
  const last = await readLastBackup();
  if (isBackupDue(last.state === "made" ? last.at : null, new Date())) {
    try {
      await runBackup();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error, "- next attempt in one hour");
      await setTimeout(60 * MINUTE_MS);
    }
  }
  await setTimeout(MINUTE_MS);
}
