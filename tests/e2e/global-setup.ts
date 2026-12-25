import { spawn } from "node:child_process";
import { createTestDatabase } from "../integration/database";
import { APP_URL, SETUP_TOKEN } from "./app";

/** Runs the built app with an empty database of its own. */
export default async function globalSetup() {
  const database = await createTestDatabase();
  // For the tests, which look into the database as well.
  process.env.DATABASE_URL = database.url;
  const server = spawn("node", ["node_modules/next/dist/bin/next", "start", "--port", new URL(APP_URL).port], {
    env: { ...process.env, APP_URL, SETUP_TOKEN, AUTH_SECRET: "a".repeat(32) },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const stop = async () => {
    server.kill();
    await database.drop();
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
