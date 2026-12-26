import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext } from "@playwright/test";
import { API_KEY } from "../claude-api";
import { APP_URL } from "./app";
import { preload, startServer } from "./server";

/** What a recipe site says about a recipe for search engines, which the app reads as well. */
export type RecipePage = { name: string; recipeYield: string; recipeIngredient: string[]; recipeInstructions: string[] };

/** The port after the one of the shared app, so that working copies tested at the same time do not meet. */
export const WEEK_URL = `http://localhost:${Number(new URL(APP_URL).port) + 1}`;

/** Starts an app of its own in a world where the test says what time it is, what a recipe site shows and what the AI answers. */
export async function startWeek(pages: Record<string, RecipePage>) {
  const folder = await mkdtemp(join(tmpdir(), "tellerwoche-week-"));
  const [clock, log] = [join(folder, "clock"), join(folder, "log")];
  await Promise.all([writeFile(clock, "0"), writeFile(log, "")]);
  const site = createServer(({ url }, response) => {
    const recipe = pages[url!];
    if (!recipe) return void response.writeHead(404).end();
    const data = JSON.stringify({ "@context": "https://schema.org", "@type": "Recipe", ...recipe });
    response.setHeader("content-type", "text/html").end(`<title>${recipe.name}</title><script type="application/ld+json">${data}</script>`);
  });
  await new Promise<void>((listening) => site.listen(0, "127.0.0.1", listening));
  const stop = await startServer(WEEK_URL, {
    NODE_OPTIONS: ["keep-log.mjs", "pretend-clock.mjs", "pretend-web.mjs", "pretend-ai.mjs"].map(preload).join(" "),
    PRETENDED_CLOCK: clock,
    PRETENDED_WEB_PORT: String((site.address() as AddressInfo).port),
    KEPT_LOG: log,
    ANTHROPIC_API_KEY: API_KEY,
  });
  const greeting = (await readFile(log, "utf8")).length;
  return {
    /** Moves the clock of the app and those of the phones, which are then taken out again. Time goes on as usual from there. */
    async setTime(time: string, phones: BrowserContext[]) {
      // In one step, or else the app could read the file while it is still empty.
      await writeFile(`${clock}.new`, String(Date.parse(time) - Date.now()));
      await rename(`${clock}.new`, clock);
      await Promise.all(phones.map((phone) => phone.clock.setSystemTime(time)));
      const pages = phones.flatMap((phone) => phone.pages());
      await Promise.all(pages.map((page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))));
    },
    /** What the app has written since it has started. */
    log: async () => (await readFile(log, "utf8")).slice(greeting),
    async stop() {
      await stop();
      site.closeAllConnections();
      site.close();
      await rm(folder, { recursive: true });
    },
  };
}
