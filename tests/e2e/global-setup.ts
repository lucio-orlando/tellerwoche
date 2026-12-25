import { spawn } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestDatabase } from "../integration/database";
import { APP_URL, SETUP_TOKEN } from "./app";

const BUILT_APP = ".next/standalone";

/** Runs the built app the way the image does, with an empty database of its own. */
export default async function globalSetup() {
  // `next build` leaves these out of the standalone folder, see the Dockerfile.
  await cp(".next/static", `${BUILT_APP}/.next/static`, { recursive: true });
  await cp("public", `${BUILT_APP}/public`, { recursive: true });
  const database = await createTestDatabase();
  // For the tests, which look into the database and the files as well.
  process.env.DATABASE_URL = database.url;
  process.env.DATA_DIR = await mkdtemp(join(tmpdir(), "tellerwoche-"));
  const { hostname, port } = new URL(APP_URL);
  const server = spawn("node", ["server.js"], {
    cwd: BUILT_APP,
    env: { ...process.env, APP_URL, SETUP_TOKEN, AUTH_SECRET: "a".repeat(32), HOSTNAME: hostname, PORT: port },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const stop = async () => {
    server.kill();
    await database.drop();
    await rm(process.env.DATA_DIR!, { recursive: true });
  };
  try {
    await untilHealthy();
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}

async function untilHealthy() {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch(`${APP_URL}/api/health`).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("The app did not start");
}
