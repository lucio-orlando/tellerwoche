import { spawn } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import { AUTH_SECRET, AUTH_SECRET_PREVIOUS, SETUP_TOKEN } from "./app";
import { keepLog } from "./server-log";

export const BUILT_APP = ".next/standalone";

/** For NODE_OPTIONS: loads a file of the tests into the app before anything else. */
export const preload = (file: string) => `--import ${JSON.stringify(resolve("tests/e2e", file))}`;

/** Starts the built app the way the image does. DATABASE_URL, DATA_DIR and SERVER_LOG must be set. Returns how to stop it, which tells the exit code. */
export async function startServer(url: string, settings: Record<string, string> = {}) {
  // Or else the tests would talk to that one, which may belong to the tests of another working copy.
  if (await isHealthy(url)) throw new Error(`Another app already runs at ${url}`);
  const { hostname, port } = new URL(url);
  const { NODE_OPTIONS = "", ...others } = settings;
  const server = spawn("node", ["server.js"], {
    cwd: BUILT_APP,
    env: {
      ...process.env,
      APP_URL: url,
      SETUP_TOKEN,
      AUTH_SECRET,
      AUTH_SECRET_PREVIOUS,
      HOSTNAME: hostname,
      PORT: port,
      // Never the key or the settings of whoever runs the tests.
      ANTHROPIC_API_KEY: "",
      AI_MODEL: "",
      AI_MONTHLY_LIMIT_USD: "",
      AI_DAILY_REQUESTS: "",
      SMTP_URL: "",
      MAIL_FROM: "",
      BACKUP_PUBLIC_KEY: "",
      ...others,
      // Always, so that no test can forget it.
      NODE_OPTIONS: `${preload("pretend-open-food-facts.mjs")} ${NODE_OPTIONS}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  keepLog(server);
  const isClosed = once(server, "close") as Promise<[code: number | null]>;
  const stop = async () => {
    server.kill();
    return (await isClosed)[0];
  };
  try {
    await untilHealthy(url);
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}

async function untilHealthy(url: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await isHealthy(url)) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error("The app did not start");
}

const isHealthy = async (url: string) => (await fetch(`${url}/api/health`).catch(() => null))?.ok === true;
