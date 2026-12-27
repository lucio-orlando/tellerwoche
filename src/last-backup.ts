import { access, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { LastBackup } from "@/domain/backup-schedule";

/** What scripts/backup.sh has noted about the last good backup. For the backup service, as only it can open the folder. */
export async function readLastBackup(folder = process.env.BACKUP_DIR || "/backups"): Promise<LastBackup> {
  try {
    return madeAt(await readFile(join(folder, "last-success"), "utf8"));
  } catch (error) {
    // Without the folder, or closed out of it, nobody can tell. In an open folder, a missing note means that there was none.
    const isMissing = (error as NodeJS.ErrnoException).code === "ENOENT";
    return isMissing && (await access(folder).then(() => true, () => false)) ? { state: "none" } : { state: "unknown" };
  }
}

const NOTE = "last-backup";
const sharedFolder = () => process.env.BACKUP_STATUS_DIR || "/backup-status";

/**
 * Tells the app, which does not see the backups. compose.yaml shares a folder of its own for this note. If nobody can
 * tell any more, what was known before stays: it gets old by itself, and then the app warns.
 */
export async function shareLastBackup(last: LastBackup, folder = sharedFolder()): Promise<void> {
  if (last.state === "unknown") return;
  const unfinished = join(folder, `.${NOTE}`);
  await writeFile(unfinished, last.state === "made" ? last.at.toISOString() : "none");
  await rename(unfinished, join(folder, NOTE));
}

/** What the backup service has said last. Before it has said anything, nobody can tell. */
export async function readSharedLastBackup(folder = sharedFolder()): Promise<LastBackup> {
  const note = await readFile(join(folder, NOTE), "utf8").catch(() => "unknown");
  return note === "none" ? { state: "none" } : madeAt(note);
}

function madeAt(written: string): LastBackup {
  const at = new Date(written.trim());
  return Number.isNaN(at.getTime()) ? { state: "unknown" } : { state: "made", at };
}
