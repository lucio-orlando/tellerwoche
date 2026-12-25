import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Runs scripts/backup.sh, which reads the database from the PG* variables. Rejects unless the backup is complete. */
export async function runBackup(databaseVariables: Record<string, string> = {}): Promise<void> {
  const script = spawn("scripts/backup.sh", { env: { ...process.env, ...databaseVariables }, stdio: "inherit" });
  const [code] = await once(script, "exit");
  if (code !== 0) throw new Error("The backup failed, see above");
}

/** For the PostgreSQL programs. As arguments, the password would be visible in the process list. */
export function databaseVariables(databaseUrl: string): Record<string, string> {
  const { hostname, port, username, password, pathname } = new URL(databaseUrl);
  return {
    PGHOST: hostname,
    PGPORT: port || "5432",
    PGUSER: decodeURIComponent(username),
    PGPASSWORD: decodeURIComponent(password),
    PGDATABASE: decodeURIComponent(pathname.slice(1)),
  };
}

/** When the last good backup was started, or null if there is none. */
export async function lastBackupAt(folder = "/backups"): Promise<Date | null> {
  const written = await readFile(join(folder, "last-success"), "utf8").catch(() => "");
  const time = new Date(written.trim());
  return Number.isNaN(time.getTime()) ? null : time;
}
