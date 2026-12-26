import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { messages } from "@/messages";
import { API_KEY } from "../claude-api";
import { member } from "./app";
import { db } from "./db";
import { everywhere } from "./everywhere";
import { createHousehold, signIn } from "./household";
import { BUILT_APP, startServer } from "./server";

test.describe.configure({ mode: "serial", timeout: 120_000 });

/** A second app with the same database and a key, which is no real one. Nothing in these tests asks the AI. */
const WITH_KEY = "http://localhost:3101";
let stopServer = () => {};

test.beforeAll(async () => {
  await createHousehold();
  stopServer = await startServer(WITH_KEY, { ANTHROPIC_API_KEY: API_KEY });
});
test.afterAll(() => stopServer());

test("without a key, administrators see that AI is off", async ({ browser }) => {
  await everywhere(browser, async ({ page, t, check }) => {
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await page.goto("/einstellungen");
    await page.getByRole("link", { name: `${t.ai.title} ${t.ai.off}` }).click();
    await expect(page.getByRole("heading", { name: t.ai.off })).toBeVisible();
    await expect(page.getByText(/0[.,]00.*2[.,]00/s)).toBeVisible();
    await check("ai-off");
  });
});

test("with a key, administrators see the cost of the month and never the key", async ({ browser }) => {
  await db`
    insert into ai_usage (month, micro_usd)
    values (to_char(now() at time zone 'Europe/Zurich', 'YYYY-MM'), 70001)`;
  await everywhere(
    browser,
    async ({ page, t, check }) => {
      const answers: Promise<string>[] = [];
      page.on("response", (response) => {
        const headers = JSON.stringify(response.headers());
        answers.push(response.text().then((body) => headers + body, () => headers));
      });
      await signIn({ page, t });
      await expect(page).toHaveURL(`${WITH_KEY}/`);
      await page.goto("/einstellungen");
      await page.getByRole("link", { name: `${t.ai.title} ${t.ai.on}` }).click();
      await expect(page.getByRole("heading", { name: t.ai.on })).toBeVisible();
      // Rounded up to cents.
      await expect(page.getByText(/0[.,]08.*2[.,]00/s)).toBeVisible();
      await check("ai-on");
      expect((await Promise.all(answers)).join()).not.toContain(API_KEY);
    },
    WITH_KEY,
  );
});

test("other members find nothing about it", async ({ page }) => {
  const t = messages.en;
  await signIn({ page, t }, member);
  await expect(page).toHaveURL("/");
  await page.goto("/einstellungen");
  await expect(page.getByRole("link", { name: t.people.title })).toBeVisible();
  await expect(page.getByRole("link", { name: t.ai.title })).toHaveCount(0);
  await page.goto("/einstellungen/ki");
  await expect(page.getByRole("heading", { name: t.notFound.title })).toBeVisible();
  await expect(page.getByText(t.ai.cost)).toHaveCount(0);
});

test("what browsers download contains no part of the AI", async () => {
  const folder = join(BUILT_APP, ".next/static");
  const files = (await readdir(folder, { recursive: true })).filter((name) => name.endsWith(".js"));
  expect(files.length).toBeGreaterThan(5);
  for (const file of files) {
    const code = await readFile(join(folder, file), "utf8");
    expect(code, file).not.toMatch(/ANTHROPIC_API_KEY|api\.anthropic\.com|claude-haiku|sk-ant/);
  }
});
