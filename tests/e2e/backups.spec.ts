import { mkdir, rm } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { fill } from "@/i18n/format";
import { shareLastBackup } from "@/last-backup";
import { messages } from "@/messages";
import { member } from "./app";
import { createHousehold, signIn } from "./household";

const t = messages["de-CH"];
const texts = t.settings.backup;
test.use({ locale: "de-CH" });

const HOUR_MS = 3_600_000;
// The tests stand in for the backup service.
const folder = process.env.BACKUP_STATUS_DIR!;
const madeAt = (time: number) => shareLastBackup({ state: "made", at: new Date(time) }, folder);

test.beforeEach(async () => {
  await createHousehold();
  await mkdir(folder);
});
test.afterEach(() => rm(folder, { recursive: true, force: true }));

async function open(page: Page) {
  await page.goto("/einstellungen");
  await expect(page.getByRole("heading", { name: t.settings.title, level: 1 })).toBeVisible();
}
const row = (page: Page) => page.getByRole("listitem").filter({ hasText: texts.title });
/** The colour alone would not tell everybody. */
const sign = (page: Page, name: "database-backup" | "triangle-alert" | "circle-question-mark") => row(page).locator(`svg.lucide-${name}`);
const warning = (page: Page) => page.getByRole("main").getByRole("alert");

test("administrators see when the last backup was made, and are warned once none has been made for two days", async ({ page }) => {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await madeAt(Date.now() - 1000);
  await open(page);
  await expect(row(page)).toContainText(/Zuletzt (heute|gestern), \d\d:\d\d/);
  // The app under test has no key for backups, which matters less on this computer than on a server.
  await expect(row(page)).toContainText(texts.notEncrypted);
  await expect(sign(page, "database-backup")).toBeVisible();
  await expect(warning(page)).toHaveCount(0);

  await madeAt(Date.now() - 121 * HOUR_MS);
  await open(page);
  await expect(row(page)).toContainText(/Zuletzt am \d+\.\s\p{L}+ \d{4}, \d\d:\d\d/u);
  await expect(sign(page, "triangle-alert")).toBeVisible();
  await expect(warning(page)).toHaveText(fill(texts.oldWarning, { days: 5 }));
});

test("no backup yet and not being able to tell are two different things", async ({ page }) => {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await shareLastBackup({ state: "none" }, folder);
  await open(page);
  await expect(row(page)).toContainText(texts.none);
  await expect(sign(page, "triangle-alert")).toBeVisible();
  await expect(warning(page)).toHaveText(texts.noneWarning);

  await rm(folder, { recursive: true });
  await open(page);
  await expect(row(page)).toContainText(texts.unknown);
  await expect(sign(page, "circle-question-mark")).toBeVisible();
  await expect(row(page)).not.toContainText("Zuletzt");
});

test("nobody else hears about backups", async ({ page }) => {
  await signIn({ page, t }, member);
  await expect(page).toHaveURL(/\/(willkommen)?$/);
  await open(page);
  await expect(page.getByText(texts.title)).toHaveCount(0);
  await expect(warning(page)).toHaveCount(0);
});
