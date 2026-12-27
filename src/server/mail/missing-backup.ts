import { db } from "@/db/client";
import { backupStatus } from "@/domain/backup-schedule";
import { readSharedLastBackup } from "@/last-backup";
import { administrators, queueMail } from "./queue";

/**
 * Can be called often, as one such mail a day is the limit. Also if nobody can tell: the backup service says something
 * within a minute, unless it does not run or may not open its folder.
 */
export async function alertAboutMissingBackup(): Promise<void> {
  const now = new Date();
  const { state } = backupStatus(await readSharedLastBackup(), now);
  if (state !== "recent") await queueMail(db, "backup_missing", await administrators(db), { at: now });
}
