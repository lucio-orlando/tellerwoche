import { expect, type Page, test } from "@playwright/test";
import { messages } from "@/messages";
import { GROUND } from "@/theme-colors";
import { createHousehold, signIn, signOut } from "./household";

test.describe.configure({ timeout: 90_000 });
test.beforeEach(async () => void (await createHousehold()));

const t = messages.en;
const NAMES = t.settings.theme;
type Mode = keyof typeof GROUND;

const button = (page: Page, theme: Mode | "auto") => page.getByRole("button", { name: NAMES[theme], exact: true });
const hex = (rgb: string) => `#${rgb.match(/\d+/g)!.map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`;

/** The colour behind everything, and the one that the browser gives to its own bar. */
async function colours(page: Page) {
  const [ground, bar] = await page.evaluate(() => {
    const applies = (meta: HTMLMetaElement) => !meta.media || matchMedia(meta.media).matches;
    const bars = [...document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")].filter(applies);
    return [getComputedStyle(document.body).backgroundColor, bars.map(({ content }) => content).join()] as const;
  });
  return { ground: hex(ground), bar };
}

const looks = (page: Page, mode: Mode) => expect.poll(() => colours(page)).toEqual({ ground: GROUND[mode], bar: GROUND[mode] });

/** What the server has already written into the page, before any script runs. */
async function answered(page: Page, path: string) {
  const html = await (await page.request.get(path)).text();
  return html.match(/<html[^>]*>/)![0].match(/data-theme="(\w+)"/)?.[1] ?? "auto";
}

const savedIn = async (page: Page) => (await page.context().cookies()).find(({ name }) => name === "theme")?.value;

async function openSettings(page: Page) {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto("/einstellungen");
}

for (const device of ["light", "dark"] as const) {
  test.describe(`on a device in the ${device}`, () => {
    test.use({ colorScheme: device });

    test("a choice changes the page at once, and lasts", async ({ page }) => {
      await openSettings(page);
      await expect(button(page, "auto")).toHaveAttribute("aria-pressed", "true");
      await looks(page, device);
      for (const theme of ["dark", "light", "auto"] as const) {
        const mode = theme === "auto" ? device : theme;
        await page.evaluate(() => document.body.setAttribute("data-same-page", ""));
        await button(page, theme).click();
        await looks(page, mode);
        await expect(button(page, theme)).toHaveAttribute("aria-pressed", "true");
        await expect(page.getByRole("group", { name: NAMES.title }).getByRole("button", { pressed: true })).toHaveCount(1);
        await expect(page.locator("body")).toHaveAttribute("data-same-page");
        await expect.poll(() => answered(page, "/einstellungen")).toBe(theme);
        expect(await savedIn(page)).toBe(theme === "auto" ? undefined : theme);
        await page.reload();
        await looks(page, mode);
        // So that not even the empty page before the first drawing is white in the dark.
        await expect(page.locator("meta[name=color-scheme]")).toHaveAttribute("content", theme === "auto" ? "light dark" : theme);
        await expect(button(page, theme)).toHaveAttribute("aria-pressed", "true");
      }
    });

    test("it stays after signing out, as it belongs to the device", async ({ page }) => {
      const other = device === "light" ? "dark" : "light";
      await openSettings(page);
      await button(page, other).click();
      await expect.poll(() => answered(page, "/einstellungen")).toBe(other);
      await signOut({ page, t });
      await looks(page, other);
      await page.reload();
      await looks(page, other);
      expect(await answered(page, "/login")).toBe(other);
      expect(await answered(page, "/gibt-es-nicht")).toBe(other);
    });

    test("an unknown value in the cookie is as good as none", async ({ page, baseURL }) => {
      await page.context().addCookies([{ name: "theme", value: "purple", url: baseURL! }]);
      await page.goto("/login");
      await looks(page, device);
      expect(await answered(page, "/login")).toBe("auto");
    });

    test("the days have their deep shades wherever the page is dark, and today stays bright", async ({ page }) => {
      await openSettings(page);
      for (const theme of ["auto", "dark", "light"] as const) {
        await button(page, theme).click();
        const mode = theme === "auto" ? device : theme;
        await looks(page, mode);
        const found = await page.evaluate(() => {
          const read = (attributes: Record<string, string>) => {
            const day = document.body.appendChild(document.createElement("div"));
            for (const [name, value] of Object.entries(attributes)) day.setAttribute(name, value);
            const style = getComputedStyle(day);
            const values = ["--day", "--on-day", "--ground"].map((name) => style.getPropertyValue(name).trim());
            day.remove();
            return values;
          };
          return { monday: read({ "data-day": "0" }), thursday: read({ "data-day": "3" }), today: read({ "data-day": "3", "data-today": "true" }) };
        });
        const ground = mode === "light" ? "#fff" : GROUND.dark;
        const bright = { monday: ["#a11d5c", "#fff", ground], thursday: ["#ffca2c", "#17151a", ground] };
        const deep = { monday: ["#5e1338", "#ffc9e0", ground], thursday: ["#6b5200", "#ffe9a6", ground] };
        expect(found, theme).toEqual({ ...(mode === "light" ? bright : deep), today: bright.thursday });
      }
    });
  });
}

test("if a choice cannot be saved, the page goes back and says so", async ({ page }) => {
  await openSettings(page);
  await looks(page, "light");
  await page.context().setOffline(true);
  await button(page, "dark").click();
  await expect(page.locator("main").getByRole("alert")).toBeFocused();
  await expect(button(page, "auto")).toHaveAttribute("aria-pressed", "true");
  await looks(page, "light");
  await page.context().setOffline(false);
  await button(page, "dark").click();
  await looks(page, "dark");
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
});

test("the server keeps no other value than the three", async ({ page }) => {
  await openSettings(page);
  await page.route("**/einstellungen", (route) => {
    const body = route.request().postData();
    return body ? route.continue({ postData: body.replace(/\bdark\b/, "purple") }) : route.fallback();
  });
  await button(page, "dark").click();
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await looks(page, "light");
  expect(await savedIn(page)).toBeUndefined();
});

test("only members can choose", async ({ page }) => {
  await openSettings(page);
  await page.context().clearCookies();
  await button(page, "dark").click();
  await expect(page).toHaveURL("/login");
  await looks(page, "light");
  expect(await savedIn(page)).toBeUndefined();
});
