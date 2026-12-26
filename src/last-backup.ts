import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { LastBackup } from "@/domain/backup-schedule";

/**
 * What scripts/backup.sh has noted about the last good backup. This is all that the app ever reads of the folder,
 * which compose.yaml gives it without the right to write.
 */
export async function readLastBackup(folder = process.env.BACKUP_DIR || "/backups"): Promise<LastBackup> {
  try {
    const at = new Date((await readFile(join(folder, "last-success"), "utf8")).trim());
    return Number.isNaN(at.getTime()) ? { state: "unknown" } : { state: "made", at };
  } catch (error) {
    // Without the folder, or closed out of it, nobody can tell. In an open folder, a missing note means that there was none.
    const isMissing = (error as NodeJS.ErrnoException).code === "ENOENT";
    return isMissing && (await access(folder).then(() => true, () => false)) ? { state: "none" } : { state: "unknown" };
  }
}
