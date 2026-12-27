import { db } from "@/db/client";
import { backupStatus } from "@/domain/backup-schedule";
import { readSharedLastBackup } from "@/last-backup";
import { administrators, queueMail } from "./queue";

/** Can be called often, as one such mail a day is the limit. If nobody can tell, only the settings say so. */
export async function alertAboutMissingBackup(): Promise<void> {
  const now = new Date();
  const { state } = backupStatus(await readSharedLastBackup(), now);
  if (state === "old" || state === "none") await queueMail(db, "backup_missing", await administrators(db), { at: now });
}
