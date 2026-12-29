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
    return [...document.querySelectorAll(".head .jump a, .head .field")]
      .filter((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        const nearest = Math.hypot(x - Math.min(Math.max(x, left), right), y - Math.min(Math.max(y, top), bottom));
        return nearest < plate.width / 2;
      })
      .map((element) => element.textContent);
  });

const problemsOf = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(" ")}`);
};

const chooseTheme = (page: Page, theme: string) => page.addInitScript((chosen) => localStorage.setItem("theme", chosen), theme);

const finderOf = (page: Page) => page.getByRole("dialog", { name: "Search the guide" });
const fieldOf = (page: Page) => page.getByRole("searchbox", { name: "Search the guide" });
const menuOf = (page: Page) => page.locator(".here summary");

for (const { file, title } of CHAPTERS) {
  for (const theme of ["light", "dark"]) {
    test(`${title} can be read by everybody, ${theme}`, async ({ page }) => {
      await chooseTheme(page, theme);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(GUIDE_URL + file);
      expect(await problemsOf(page)).toEqual([]);
    });
  }

  test(`${title} fits on small and large screens`, async ({ page }) => {
    await page.goto(GUIDE_URL + file);
    for (const width of [320, 390, 640, 768, 1024, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      const [needed, there] = await widthOf(page);
      expect(needed, `at ${width}`).toBe(there);
      expect(await onPlateOf(page), `at ${width}`).toEqual([]);
      const { width: button } = (await page.getByRole("button", { name: "Switch between light and dark" }).boundingBox())!;
      expect(button, `at ${width}`).toBeGreaterThanOrEqual(44);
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

test("the chosen way to the server stays for the next visit, and a link can choose it", async ({ page }) => {
  await page.goto(`${GUIDE_URL}server.html`);
  await page.getByRole("radio", { name: "A tunnel" }).check();
  await page.reload();
  await expect(page.getByRole("radio", { name: "A tunnel" })).toBeChecked();
  await expect(page.getByText("These steps are for “A tunnel”.")).toBeVisible();

  await page.goto(GUIDE_URL);
  await page.getByRole("link", { name: "Your proxy" }).click();
  await expect(page.getByRole("radio", { name: "A proxy on this server" })).toBeChecked();
  await expect(page.getByRole("heading", { name: "How do visitors get there?" })).toBeInViewport();
});

test("a link to steps of another way shows them", async ({ page }) => {
  await page.goto(`${GUIDE_URL}server.html`);
  const hidden = await page.locator("[data-way][hidden]").first().evaluate((element) => (element.id = "somewhere"));
  await page.evaluate((id) => (location.hash = id), hidden);
  await expect(page.locator("#somewhere")).toBeInViewport();
});

test("the guide is light until somebody switches it, and then stays so", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`${GUIDE_URL}how-it-works.html`);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator(".in-light")).toBeVisible();
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect(page.locator(".in-dark")).toBeVisible();
  await expect(page.locator(".in-light")).toBeHidden();
  await page.getByRole("link", { name: /Next chapter/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("On your computer");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(19, 18, 21)");
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test.describe("the search", () => {
  test("finds a setting from any page, and shows it", async ({ page }) => {
    await page.goto(`${GUIDE_URL}how-it-works.html`);
    await page.getByRole("button", { name: "Search the guide" }).click();
    await fieldOf(page).fill("change port");
    const first = finderOf(page).locator(".results a").first();
    await expect(first).toContainText("APP_PORT");
    await expect(first).toContainText("Settings");
    await expect(first.locator("mark").first()).toHaveText("port");
    await first.click();
    await expect(page).toHaveURL(`${GUIDE_URL}settings.html#APP_PORT`);
    await expect(page.locator("#APP_PORT")).toBeInViewport();
  });

  test("works with the keyboard alone", async ({ page }) => {
    await page.goto(GUIDE_URL);
    await page.keyboard.press("/");
    await expect(fieldOf(page)).toBeFocused();
    await expect(fieldOf(page)).toHaveValue("");
    await page.keyboard.press("ArrowDown");
    await expect(finderOf(page).getByRole("link", { name: /How do I update/ })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.type("traefik");
    await expect(finderOf(page).locator(".results a").first()).toContainText("A proxy in Docker");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("radio", { name: "A proxy in Docker" })).toBeChecked();

    await page.keyboard.press("ControlOrMeta+k");
    await expect(finderOf(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(finderOf(page)).toBeHidden();
  });

  test("goes back to the same place once more, and out of the way with a click beside it", async ({ page }) => {
    await page.goto(`${GUIDE_URL}backups.html#updating`);
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.keyboard.press("/");
    await finderOf(page).getByRole("link", { name: /How do I update/ }).click();
    await expect(finderOf(page)).toBeHidden();
    await expect(page.getByRole("heading", { name: "Updating", exact: true })).toBeInViewport();
    await page.keyboard.press("/");
    await page.mouse.click(5, 300);
    await expect(finderOf(page)).toBeHidden();
  });

  test("says so if there is nothing, or no connection", async ({ page }) => {
    await page.goto(GUIDE_URL);
    await page.keyboard.press("/");
    await fieldOf(page).fill("xylophone");
    await expect(finderOf(page).getByRole("status")).toHaveText("Nothing in the guide has “xylophone” in it. Try another word for it.");
    await fieldOf(page).fill("");
    await expect(finderOf(page).getByText("Often looked for")).toBeVisible();
    await expect(finderOf(page).getByRole("status")).toBeEmpty();
  });

  for (const theme of ["light", "dark"]) {
    test(`can be read by everybody, ${theme}`, async ({ page }) => {
      await chooseTheme(page, theme);
      await page.goto(GUIDE_URL);
      await page.keyboard.press("/");
      expect(await problemsOf(page)).toEqual([]);
      await fieldOf(page).fill("backup");
      await expect(finderOf(page).locator(".results a").first()).toBeVisible();
      expect(await problemsOf(page)).toEqual([]);
    });
  }
});

test.describe("the bar at the top", () => {
  for (const width of [390, 1280]) {
    test(`says what is being read, and leads to the other sections, ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${GUIDE_URL}server.html`);
      await expect(menuOf(page)).toHaveText(/On a server\s*Contents/);
      await expect(page.locator(".lens")).toBeHidden();
      await page.goto(`${GUIDE_URL}server.html#iphone`);
      await expect(menuOf(page)).toHaveText(/On a server\s*On the phone/);
      await expect(page.locator(".lens")).toBeVisible();

      const before = await page.evaluate(() => scrollY);
      await menuOf(page).click();
      expect(await page.evaluate(() => scrollY)).toBe(before);
      const colourOf = (where: string) => page.locator(where).evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(await colourOf(".menu")).toBe(await colourOf(".bar"));
      expect(await problemsOf(page)).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(page.locator(".menu")).toBeHidden();
      await expect(menuOf(page)).toBeFocused();

      await menuOf(page).click();
      await page.locator(".menu").getByRole("link", { name: "Firewall rules" }).click();
      await expect(page.locator(".menu")).toBeHidden();
      await expect(menuOf(page)).toHaveText(/Firewall rules/);
      const [bar, heading] = await Promise.all([page.locator(".bar").boundingBox(), page.getByRole("heading", { name: "Firewall rules" }).boundingBox()]);
      expect(heading!.y).toBeGreaterThan(bar!.y + bar!.height);
    });
  }

  test("has every chapter behind one button on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${GUIDE_URL}computer.html`);
    await menuOf(page).click();
    await page.locator(".menu").getByRole("link", { name: "Safety and help" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Safety and help");
  });

  test("hides nothing from whoever moves with the keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${GUIDE_URL}settings.html`);
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.locator(".next").focus();
    for (let presses = 0; presses < 60; presses++) {
      await page.keyboard.press("Shift+Tab");
      const [name, top, bar] = await page.evaluate(() => {
        const focused = document.activeElement!;
        return [focused.textContent, focused.closest(".bar") ? Infinity : focused.getBoundingClientRect().top, document.querySelector(".bar")!.getBoundingClientRect().bottom] as const;
      });
      expect(top, `${name}`).toBeGreaterThanOrEqual(bar - 1);
    }
  });
});

test("the first stop of the keyboard leads to the content", async ({ page }) => {
  await page.goto(`${GUIDE_URL}settings.html`);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement!.closest("main") !== null)).toBe(true);
});

test("a phone shows on the first screen that there are chapters", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(GUIDE_URL);
  await page.evaluate(() => document.fonts.ready);
  const { y } = (await page.getByRole("heading", { name: "How it works" }).boundingBox())!;
  expect(y).toBeLessThan(810);
});
