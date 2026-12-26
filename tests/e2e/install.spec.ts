import { type APIRequestContext, expect, test } from "@playwright/test";
import sharp from "sharp";
import { messages } from "@/messages";
import { createHousehold, signIn } from "./household";

type Manifest = {
  name: string; short_name: string; id: string; start_url: string; scope: string; display: string; lang: string;
  background_color: string; theme_color: string; description: string;
  icons: { src: string; sizes: string; type: string; purpose: string }[];
};

test.use({ locale: "de-CH" });

const picture = async (request: APIRequestContext, path: string) => sharp(await (await request.get(path)).body());

test("the app can be installed, and starts with the week", async ({ page, request }) => {
  await page.goto("/login");
  const link = await page.locator("link[rel=manifest]").getAttribute("href");
  const response = await request.get(link!, { headers: { "accept-language": "es" } });
  expect(response.headers()["content-type"]).toContain("application/manifest+json");
  const manifest = (await response.json()) as Manifest;
  expect(manifest).toMatchObject({
    name: "Tellerwoche", short_name: "Tellerwoche", id: "/", start_url: "/", scope: "/", display: "standalone",
    lang: "es", description: messages.es.appDescription, background_color: "#ffffff", theme_color: "#ffffff",
  });
  expect(manifest.icons.map(({ sizes, purpose }) => `${sizes} ${purpose}`)).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
  for (const { src, sizes, type } of manifest.icons) {
    const { width, height, format } = await (await picture(request, src)).metadata();
    expect([`${width}x${height}`, `image/${format}`]).toEqual([sizes, type]);
  }
});

test("a phone that cuts the icon to a circle cuts off nothing of the plate", async ({ request }) => {
  const icon = await picture(request, "/icons/maskable-512.png");
  const { data, info } = await icon.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const ground = [...data.subarray(0, 3)];
  expect(ground).toEqual([0x1c, 0x3f, 0x86]);
  let furthest = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const at = (y * info.width + x) * info.channels;
      if (ground.some((value, channel) => data[at + channel] !== value)) furthest = Math.max(furthest, Math.hypot(x - 255.5, y - 255.5));
    }
  }
  // The safe zone is a circle of 80 % of the width.
  expect(furthest).toBeGreaterThan(130);
  expect(furthest).toBeLessThan(204);
});

test("an iPhone gets an icon without holes, and a tab one for small sizes", async ({ page, request }) => {
  await page.goto("/login");
  const hrefOf = (rel: string) => page.locator(rel).first().getAttribute("href");
  const apple = await picture(request, (await hrefOf("link[rel=apple-touch-icon]"))!);
  expect(await apple.metadata()).toMatchObject({ width: 180, height: 180, hasAlpha: false });
  await expect(page.locator("meta[name=apple-mobile-web-app-title]")).toHaveAttribute("content", "Tellerwoche");
  expect(await hrefOf("link[rel=icon][type='image/svg+xml']")).toMatch(/icon/);
  const favicon = await (await request.get("/favicon.ico")).body();
  // The type of the file, and how many sizes are in it.
  expect([favicon.readUInt16LE(2), favicon.readUInt16LE(4)]).toEqual([1, 3]);
});

test("the bar of the browser has the colour of the page", async ({ page }) => {
  await page.goto("/login");
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const hex = (color: string) => `#${color.match(/\d+/g)!.map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator(`meta[name=theme-color][media*=${colorScheme}]`)).toHaveAttribute("content", hex(await ground()));
  }
});

test("whoever is signed in stays so when the app is closed and started from the Home Screen", async ({ page, browser }) => {
  await createHousehold();
  await signIn({ page, t: messages["de-CH"] });
  await expect(page).not.toHaveURL("/login");
  // What a browser keeps when it is closed: only cookies that say how long.
  const kept = (await page.context().cookies()).filter(({ expires }) => expires > Date.now() / 1000 + 86_400);
  const later = await browser.newContext({ locale: "de-CH" });
  await later.addCookies(kept);
  const app = await later.newPage();
  await app.goto("/");
  await expect(app).not.toHaveURL("/login");
  await expect(app.getByRole("navigation", { name: messages["de-CH"].navigation.label })).toBeVisible();
  await later.close();
});

test("the browser may keep the icons, also those of somebody who is signed out", async ({ request }) => {
  for (const path of ["/favicon.ico", "/icon.svg", "/apple-icon.png"]) {
    expect((await request.get(path)).headers()["cache-control"], path).not.toContain("no-store");
  }
});
