import { expect, test } from "@playwright/test";
import { messages } from "@/messages";
import { admin, APP_URL } from "./app";
import { createHousehold } from "./household";
import { secretsIn, serverLog } from "./server-log";

test.use({ locale: "de-CH" });
const t = messages["de-CH"];

test("at another address than its own, the app says so instead of blaming the connection, and so does the log", async ({ page }) => {
  await createHousehold();
  const elsewhere = APP_URL.replace("localhost", "elsewhere.localhost");
  const before = serverLog().length;
  await page.goto(`${elsewhere}/login`);
  await page.getByLabel(t.fields.email).fill(admin.email);
  await page.getByLabel(t.fields.password, { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: t.login.submit }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.errors.wrongAddress);
  await expect(page.getByLabel(t.fields.email)).toHaveValue(admin.email);
  const log = serverLog().slice(before);
  expect(log).toContain(`Refused a form that was sent from ${elsewhere}. Forms only work at APP_URL, which is ${APP_URL}.`);
  expect(secretsIn(log)).toEqual([]);
});
