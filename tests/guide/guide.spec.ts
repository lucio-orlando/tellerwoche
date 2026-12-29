import { AxeBuilder } from "@axe-core/playwright";
import { test as base, expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CHAPTERS } from "../../guide/pages";
import { GUIDE_URL } from "../../src/guide-url";

const FOLDER = join(import.meta.dirname, "../../dist/guide");

/** The built guide at the address where GitHub will show it. Nothing else can be reached, and nothing may complain. */
const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const wrong: string[] = [];
    page.on("console", (message) => message.type() === "error" && wrong.push(message.text()));
    page.on("pageerror", (error) => wrong.push(error.message));
    await page.route("**/*", (route) => {
      const { href, pathname } = new URL(route.request().url());
      const path = join(FOLDER, pathname.replace("/tellerwoche/", "/").replace(/\/$/, "/index.html"));
      if (href.startsWith(GUIDE_URL) && existsSync(path)) return route.fulfill({ path });
      wrong.push(`asked for ${href}`);
      return route.abort();
    });
    await use(page);
    expect(wrong).toEqual([]);
  },
});

const widthOf = (page: Page) => page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);

/** What of the head of a page lies on the round plate beside it. */
const onPlateOf = (page: Page) =>
  page.evaluate(() => {
    const plate = document.querySelector(".head .plate")?.getBoundingClientRect();
    if (!plate?.width) return [];
    const [x, y] = [plate.x + plate.width / 2, plate.y + plate.height / 2];
    return [...document.querySelectorAll(".head .jump a, .head input")]
      .filter((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        const nearest = Math.hypot(x - Math.min(Math.max(x, left), right), y - Math.min(Math.max(y, top), bottom));
        return nearest < plate.width / 2;
      })
      .map((element) => element.textContent);
  });

for (const { file, title } of CHAPTERS) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`${title} can be read by everybody, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.goto(GUIDE_URL + file);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(" ")}`)).toEqual([]);
    });
  }

  test(`${title} fits on small and large screens`, async ({ page }) => {
    await page.goto(GUIDE_URL + file);
    for (const width of [320, 390, 640, 768, 1024, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      const [needed, there] = await widthOf(page);
      expect(needed, `at ${width}`).toBe(there);
      expect(await onPlateOf(page), `at ${width}`).toEqual([]);
    }
  });
}

test("the start page shows and copies the commands for the chosen computer", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(GUIDE_URL);
  await page.getByRole("button", { name: "Windows" }).click();
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const windows = "git clone https://github.com/lucio-orlando/tellerwoche.git\ncd tellerwoche\nbash setup.sh";
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(windows);

  await page.getByRole("button", { name: "Mac and Linux" }).click();
  await expect(page.getByText("./setup.sh")).toBeVisible();
  await expect(page.getByText("bash setup.sh")).toBeHidden();
});

test("a command is copied without what the page adds for its line breaks", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`${GUIDE_URL}settings.html`);
  await page.locator("#APP_URL").getByRole("button", { name: "Copy" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("APP_URL=https://essen.example.ch");
});

test("the page about servers shows only the steps for the chosen way", async ({ page }) => {
  await page.goto(`${GUIDE_URL}server.html`);
  const steps = page.locator("#steps");
  const signs = { "Nothing yet": "docker compose logs caddy", "A proxy on this server": "proxy_pass", "A proxy in Docker": "tellerwoche-app-1", "A proxy on another machine": "APP_BIND=", "A tunnel": "cloudflared" };
  for (const way of Object.keys(signs)) {
    await page.getByRole("radio", { name: way }).check();
    for (const [other, sign] of Object.entries(signs)) await expect(steps.getByText(sign).first(), `${sign} for ${way}`).toBeVisible({ visible: other === way });
  }
});

test("the settings can be searched, and a link still finds one that the search has put away", async ({ page }) => {
  await page.goto(`${GUIDE_URL}settings.html`);
  const field = page.getByRole("searchbox", { name: "Search the settings" });
  await field.fill("smtp");
  await expect(page.locator("#SMTP_URL")).toBeVisible();
  await expect(page.locator("#APP_URL")).toBeHidden();

  await page.evaluate(() => (location.hash = "#APP_URL"));
  await expect(page.locator("#APP_URL")).toBeInViewport();
  await expect(field).toHaveValue("");

  await field.fill("zzz");
  await expect(page.getByRole("status")).toHaveText("Nothing here has “zzz” in it.");
});

test("light or dark stays as chosen on the next page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${GUIDE_URL}how-it-works.html`);
  await expect(page.locator(".in-light")).toBeVisible();
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect(page.locator(".in-dark")).toBeVisible();
  await expect(page.locator(".in-light")).toBeHidden();
  await page.getByRole("link", { name: /Next chapter/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("On your computer");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("a phone finds every chapter behind one button", async ({ page }) => {
  await page.goto(`${GUIDE_URL}computer.html`);
  await page.getByText("All chapters").click();
  await page.getByRole("link", { name: "Safety and help" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Safety and help");
});
