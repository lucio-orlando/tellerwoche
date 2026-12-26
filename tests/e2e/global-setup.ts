import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestDatabase } from "../integration/database";
import { APP_URL } from "./app";
import { BUILT_APP, startServer } from "./server";

/** Runs the built app with an empty database of its own. */
export default async function globalSetup() {
  // `next build` leaves these out of the standalone folder, see the Dockerfile.
  await cp(".next/static", `${BUILT_APP}/.next/static`, { recursive: true });
  await cp("public", `${BUILT_APP}/public`, { recursive: true });
  const database = await createTestDatabase();
  // For the tests, which look into the database and the files as well.
  process.env.DATABASE_URL = database.url;
  process.env.DATA_DIR = await mkdtemp(join(tmpdir(), "tellerwoche-"));
  const clean = async () => {
    await database.drop();
    await rm(process.env.DATA_DIR!, { recursive: true });
  };
  try {
    const stopServer = await startServer(APP_URL);
    return async () => {
      stopServer();
      await clean();
    };
  } catch (error) {
    await clean();
    throw error;
  }
}
