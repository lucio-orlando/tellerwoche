import { expect, test } from "@playwright/test";
import { messages } from "@/messages";

test("a shown password is hidden again when the form is sent", async ({ page }) => {
  const { fields, login, errors } = messages.en;
  await page.goto("/login");
  const password = page.getByLabel(fields.password, { exact: true });
  await page.getByLabel(fields.email).fill("anna@example.ch");
  await password.fill("wrong");
  await page.getByRole("button", { name: "Show Password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: login.submit }).click();
  await expect(page.getByText(errors.loginFailed)).toBeVisible();
  await expect(password).toHaveAttribute("type", "password");
});
