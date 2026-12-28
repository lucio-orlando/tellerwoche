import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestDatabase } from "../integration/database";
import { APP_URL } from "./app";
import { BUILT_APP, startServer } from "./server";
import { secretsIn, serverLog } from "./server-log";

/** Runs the built app with an empty database of its own. At the end, nothing secret may be in what it has written. */
export default async function globalSetup() {
  // `next build` leaves these out of the standalone folder, which it always empties, see the Dockerfile. What another run
  // has put there stays: copied again, it would be gone for an instant, while the app of that run needs it.
  await cp(".next/static", `${BUILT_APP}/.next/static`, { recursive: true, force: false });
  await cp("public", `${BUILT_APP}/public`, { recursive: true, force: false });
  const database = await createTestDatabase();
  // For the tests, which look into the database and the files as well.
  process.env.DATABASE_URL = database.url;
  process.env.DATA_DIR = await mkdtemp(join(tmpdir(), "tellerwoche-"));
  // Only there once a test creates it.
  process.env.BACKUP_STATUS_DIR = join(process.env.DATA_DIR, "backup-status");
  process.env.SERVER_LOG = join(process.env.DATA_DIR, "server.log");
  await writeFile(process.env.SERVER_LOG, "");
  const clean = async () => {
    await database.drop();
    await rm(process.env.DATA_DIR!, { recursive: true });
  };
  try {
    const stopServer = await startServer(APP_URL);
    return async () => {
      await stopServer();
      const secrets = secretsIn(serverLog());
      await clean();
      if (secrets.length > 0) throw new Error(`The log of the server holds secrets.\n${secrets.join("\n")}`);
    };
  } catch (error) {
    await clean();
    throw error;
  }
}
