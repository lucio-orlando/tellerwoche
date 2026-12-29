import { expect, type Page, test } from "@playwright/test";
import { GUIDE_URL } from "@/guide-url";
import { messages } from "@/messages";
import { openMailbox } from "../mailbox";
import { admin, besideApp, member } from "./app";
import { db } from "./db";
import { createHousehold, signIn } from "./household";
import { startServer } from "./server";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ locale: "en-GB" });

const t = messages.en;
const texts = t.settings.mail;
/** A second app with the same database, and with a mail server that is part of this test. */
const WITH_MAIL = besideApp(1);
let mailbox: Awaited<ReturnType<typeof openMailbox>>;
let stopServer = async (): Promise<unknown> => undefined;

test.beforeAll(async () => {
  await createHousehold();
  mailbox = await openMailbox();
  stopServer = await startServer(WITH_MAIL, { SMTP_URL: mailbox.url, MAIL_FROM: "essen@example.ch" });
});
test.afterAll(async () => {
  await stopServer();
  await mailbox.close();
});

const row = (page: Page) => page.getByRole("listitem").filter({ hasText: texts.title });

test("without a mail server, administrators see that nobody is told", async ({ page }) => {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto("/einstellungen");
  await expect(row(page)).toContainText(texts.off);
  await expect(row(page).getByRole("link")).toHaveAttribute("href", `${GUIDE_URL}settings.html#mail`);
});

test("the app sends mails by itself, and says so if one is not taken", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: WITH_MAIL });
  const page = await context.newPage();
  await signIn({ page, t });
  await expect(page).toHaveURL(`${WITH_MAIL}/`);
  await page.goto("/einstellungen");
  await expect(row(page)).toContainText(texts.on);
  await expect.poll(() => mailbox.mails.length, { timeout: 60_000 }).toBe(1);
  const [mail] = mailbox.empty();
  expect(mail).toMatchObject({ to: admin.email, subject: messages["de-CH"].mail.about.login.subject });

  mailbox.refuse(`550 <${admin.email}>: Mailbox unknown`);
  await db`insert into mail (user_id, kind, created_at, due_at) select id, 'password_changed', now(), now() from "user" where email = ${admin.email}`;
  await expect(async () => {
    await page.reload();
    await expect(row(page)).toContainText(texts.failing, { timeout: 1000 });
  }).toPass({ timeout: 60_000 });
  await context.close();
});

test("nobody else hears about mails", async ({ page }) => {
  await signIn({ page, t }, member);
  await expect(page).toHaveURL(/\/(willkommen)?$/);
  await page.goto("/einstellungen");
  await expect(page.getByRole("heading", { name: t.settings.title, level: 1 })).toBeVisible();
  await expect(row(page)).toHaveCount(0);
});
