import { once } from "node:events";
import { connect } from "node:net";
import { expect, test } from "@playwright/test";
import { APP_URL } from "./app";
import { startServer } from "./server";

test("the app ends by itself although a browser holds a silent connection open", async () => {
  const url = new URL(APP_URL);
  url.port = String(Number(url.port) + 1);
  const stop = await startServer(url.origin);
  // Browsers open such ones in advance.
  const silent = connect(Number(url.port), url.hostname).on("error", () => {});
  await once(silent, "connect");
  const started = Date.now();
  expect(await stop()).toBe(0);
  // Docker waits for 10 seconds.
  expect(Date.now() - started).toBeLessThan(8_000);
  silent.destroy();
});
