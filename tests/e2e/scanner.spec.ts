import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, chromium, expect, type Page } from "@playwright/test";
import { ZXING_WASM_SHA256 } from "barcode-detector/ponyfill";
import { messages } from "@/messages";
import { APP_URL } from "./app";
import { type Scene, writeFilm } from "./camera-film";
import { db } from "./db";
import { everywhere } from "./everywhere";
import { createHousehold, signIn } from "./household";

const t = messages.en;
const OATS = "7610200337450";
const RICE = "4006381333931";
const GUM = "96385074";

const AWAY = { seconds: 2.5 };
const FILM: Scene[] = [
  { seconds: 4, code: OATS },
  AWAY,
  { seconds: 3, code: GUM, turned: 8 },
  AWAY,
  { seconds: 3, code: RICE, bar: 6, blurred: 2 },
  AWAY,
  { seconds: 3, code: OATS, bar: 2 },
  AWAY,
];

/** A browser whose camera is a film of packages. */
const test = base.extend<object, { film: string }>({
  // The smaller browser that Playwright takes otherwise has no camera at all.
  channel: ["chromium", { scope: "worker" }],
  film: [
    async ({}, use) => {
      const folder = await mkdtemp(join(tmpdir(), "tellerwoche-film-"));
      const file = join(folder, "packages.mjpeg");
      await writeFilm(file, FILM);
      await use(file);
      await rm(folder, { recursive: true });
    },
    { scope: "worker" },
  ],
  launchOptions: [
    async ({ film }, use) =>
      use({ args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${film}`] }),
    { scope: "worker" },
  ],
});

test.beforeEach(createHousehold);

/** Counts what the page does with the camera. */
type Watched = Window & { cameras: MediaStreamTrack[]; spoken: string[]; vibrations: number; allow?: () => void };

async function openScanner(page: Page) {
  await signIn({ page, t });
  await expect(page.getByRole("heading", { name: "Zuhause" })).toBeVisible();
  await page.addInitScript(() => {
    const watched = window as unknown as Watched;
    Object.assign(watched, { cameras: [], spoken: [], vibrations: 0 });
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await open(constraints);
      watched.cameras.push(...stream.getTracks());
      return stream;
    };
    navigator.vibrate = () => ++watched.vibrations > 0;
  });
  await page.goto("/scannen");
}

const start = (page: Page) => page.getByRole("button", { name: t.scanner.start }).click();
const reading = (page: Page) => expect(page.getByText(t.scanner.hint)).toBeVisible();
/** The oldest first. */
const scans = async (page: Page) => (await page.getByRole("main").getByRole("listitem").allInnerTexts()).reverse();
const cameras = (page: Page) =>
  page.evaluate(() => (window as unknown as Watched).cameras.map(({ readyState }) => readyState));
const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

test("each package counts once while it is in view, and again after it was away", async ({ page, context }) => {
  test.setTimeout(90_000);
  await context.grantPermissions(["camera"]);
  await openScanner(page);
  await page.evaluate(() => {
    const status = document.querySelector("main p[role=status]")!;
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes) {
        for (const node of addedNodes) (window as unknown as Watched).spoken.push(node.textContent!);
      }
    }).observe(status, { childList: true });
  });
  await start(page);
  await reading(page);
  // Longer than the film, whose first package comes again at the end.
  await expect.poll(() => scans(page), { timeout: 40_000, intervals: [250] }).toHaveLength(5);
  expect(await scans(page)).toEqual([OATS, GUM, RICE, OATS, OATS]);

  const { spoken, vibrations } = await page.evaluate(() => {
    const { spoken, vibrations } = window as unknown as Watched;
    return { spoken, vibrations };
  });
  expect(vibrations).toBe(5);
  expect(spoken.map((text) => text.replace(/\D/g, ""))).toEqual([OATS, GUM, RICE, OATS, OATS]);
  expect(spoken[1]).toBe("Scanned: 9 6 3 8 5 0 7 4");
});

test.describe("under a strict policy", () => {
  /** What Next.js finds in the request, it writes into its own scripts. */
  async function enforce(page: Page, scripts: string) {
    const policy = [
      "default-src 'self'", `script-src 'self' 'nonce-dGVzdA==' ${scripts}`, "style-src 'self' 'nonce-dGVzdA=='",
      "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
    ].join("; ");
    await page.route("**/scannen", async (route) => {
      const response = await route.fetch({
        headers: { ...route.request().headers(), "content-security-policy": policy },
      });
      await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": policy } });
    });
    await page.addInitScript(() => {
      const refused: string[] = ((window as unknown as { refused: string[] }).refused = []);
      document.addEventListener("securitypolicyviolation", ({ violatedDirective, blockedURI }) =>
        refused.push(`${violatedDirective} ${blockedURI}`),
      );
    });
  }
  const refused = (page: Page) => page.evaluate(() => (window as unknown as { refused: string[] }).refused);

  test("the scanner reads with a decoder from this app", async ({ page, context }) => {
    await context.grantPermissions(["camera"]);
    const requests: string[] = [];
    const problems: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    page.on("console", (message) => ["warning", "error"].includes(message.type()) && problems.push(message.text()));
    await enforce(page, "'wasm-unsafe-eval'");
    await openScanner(page);
    expect(requests.filter((url) => url.endsWith(".wasm"))).toEqual([]);
    const decoder = page.waitForResponse((response) => response.url().endsWith(".wasm"));
    await start(page);
    await expect.poll(() => scans(page)).toEqual([OATS]);

    const response = await decoder;
    expect(response.headers()).toMatchObject({
      "content-type": "application/wasm",
      "cache-control": "public, max-age=31536000, immutable",
    });
    expect(createHash("sha256").update(await response.body()).digest("hex")).toBe(ZXING_WASM_SHA256);
    expect(requests.filter((url) => new URL(url).origin !== APP_URL)).toEqual([]);
    expect(await refused(page)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test("the scanner says so if the policy forbids the decoder, and numbers can still be typed", async ({ page, context }) => {
    await context.grantPermissions(["camera"]);
    await enforce(page, "");
    await openScanner(page);
    await start(page);
    await expect(page.getByRole("heading", { name: t.scanner.problems.notLoaded.title })).toBeVisible();
    expect(await refused(page)).toContain("script-src wasm-eval");
    expect(await cameras(page)).toEqual(["ended"]);
    await page.getByLabel(t.scanner.number).fill(OATS);
    await page.getByRole("button", { name: t.scanner.enter }).click();
    expect(await scans(page)).toEqual([OATS]);
  });
});

test("only the app itself may use the camera, and nothing may listen or locate", async ({ page }) => {
  for (const path of ["/login", "/scannen"]) {
    const policy = (await page.request.get(path)).headers()["permissions-policy"];
    expect(policy).toMatch(/^camera=\(self\), microphone=\(\), geolocation=\(\), /);
  }
});

test("a refused camera is explained, and allowed later it works", async ({ page, context }) => {
  await openScanner(page);
  await start(page);
  await expect(page.getByRole("heading", { name: t.scanner.problems.refused.title })).toBeVisible();
  await context.grantPermissions(["camera"]);
  await page.getByRole("button", { name: t.error.retry }).click();
  await reading(page);
});

test("a device without a camera takes typed numbers", async ({}) => {
  const browser = await chromium.launch({ channel: "chromium", args: ["--use-fake-device-for-media-stream=device-count=0"] });
  try {
    const context = await browser.newContext({ baseURL: APP_URL, permissions: ["camera"] });
    const page = await context.newPage();
    await openScanner(page);
    await start(page);
    await expect(page.getByRole("heading", { name: t.scanner.problems.missing.title })).toBeVisible();
    await page.getByLabel(t.scanner.number).fill(GUM);
    await page.keyboard.press("Enter");
    expect(await scans(page)).toEqual([GUM]);
  } finally {
    await browser.close();
  }
});

test("the camera stops with the page, also if it was still asking", async ({ page, context }) => {
  await context.grantPermissions(["camera"]);
  await openScanner(page);
  await start(page);
  await reading(page);
  expect(await cameras(page)).toEqual(["live"]);
  await page.getByRole("link", { name: t.navigation.settings }).click();
  await expect(page.getByRole("heading", { name: t.settings.title })).toBeVisible();
  expect(await cameras(page)).toEqual(["ended"]);

  await page.goto("/scannen");
  await page.evaluate(() => {
    const open = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      await new Promise<void>((resolve) => ((window as unknown as Watched).allow = resolve));
      return open(constraints);
    };
  });
  await start(page);
  await expect(page.getByRole("heading", { name: t.scanner.asking.title })).toBeVisible();
  await page.getByRole("link", { name: t.navigation.settings }).click();
  await expect(page.getByRole("heading", { name: t.settings.title })).toBeVisible();
  await page.evaluate(() => (window as unknown as Watched).allow!());
  await expect.poll(() => cameras(page)).toEqual(["ended"]);
});

test("nothing is read while the page is hidden, and the camera stops after a while and comes back", async ({ page, context }) => {
  test.setTimeout(60_000);
  await context.grantPermissions(["camera"]);
  await openScanner(page);
  await start(page);
  await expect.poll(() => scans(page)).toEqual([OATS]);
  await setHidden(page, true);
  // The next package passes in this time.
  await page.waitForTimeout(8_000);
  expect(await scans(page)).toEqual([OATS]);
  expect(await cameras(page)).toEqual(["live"]);
  await expect.poll(() => cameras(page)).toEqual(["ended"]);
  await page.waitForTimeout(1_000);
  expect(await cameras(page)).toEqual(["ended"]);

  await setHidden(page, false);
  await reading(page);
  expect(await cameras(page)).toEqual(["ended", "live"]);
});

test("a camera that the phone took away is opened again", async ({ page, context }) => {
  await context.grantPermissions(["camera"]);
  await openScanner(page);
  await start(page);
  await reading(page);
  await page.waitForTimeout(3_000);
  await page.evaluate(() => (window as unknown as Watched).cameras[0]!.stop());
  await expect.poll(() => cameras(page)).toEqual(["ended", "live"]);
  await reading(page);
  // The film begins again with the same package, which nobody has taken away meanwhile.
  await page.waitForTimeout(1_000);
  expect(await scans(page)).toEqual([OATS]);
  // And if it is lost at once every time, somebody has to know.
  await page.evaluate(() => (window as unknown as Watched).cameras[1]!.stop());
  await expect(page.getByRole("heading", { name: t.scanner.problems.dark.title })).toBeVisible();
  await page.getByRole("button", { name: t.error.retry }).click();
  await reading(page);
  await page.waitForTimeout(1_000);
  expect(await scans(page)).toEqual([OATS]);
});

test("a camera that never shows a picture is explained", async ({ page }) => {
  await openScanner(page);
  await page.evaluate(() => {
    // Nobody draws on it, so it has no picture, like the camera in some home screen apps on iPhones.
    navigator.mediaDevices.getUserMedia = async () => document.createElement("canvas").captureStream(0);
  });
  await start(page);
  await expect(page.getByRole("heading", { name: t.scanner.loading.title })).toBeVisible();
  await expect(page.getByRole("heading", { name: t.scanner.problems.dark.title })).toBeVisible({ timeout: 10_000 });
});

test("the light can be switched on if the camera has one", async ({ page, context }) => {
  await context.grantPermissions(["camera"]);
  await openScanner(page);
  await start(page);
  await reading(page);
  await expect(page.getByRole("button", { name: t.scanner.light })).toHaveCount(0);

  await page.reload();
  await page.evaluate(() => {
    MediaStreamTrack.prototype.getCapabilities = () => ({ torch: true }) as MediaTrackCapabilities;
    MediaStreamTrack.prototype.applyConstraints = async (constraints) => {
      (window as unknown as { light: unknown }).light = constraints;
    };
  });
  await start(page);
  const light = page.getByRole("button", { name: t.scanner.light });
  await expect(light).toHaveAttribute("aria-pressed", "false");
  await light.click();
  await expect(light).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => (window as unknown as { light: unknown }).light)).toEqual({
    advanced: [{ torch: true }],
  });
});

test("a typed number may have spaces, and a wrong one is explained", async ({ page }) => {
  await openScanner(page);
  const number = page.getByLabel(t.scanner.number);
  await expect(number).toHaveAttribute("inputmode", "numeric");
  await number.fill("7610200");
  await page.keyboard.press("Enter");
  await expect(number).toHaveAccessibleDescription(new RegExp(`^${t.scanner.numberProblems.incomplete}`));
  await expect(number).toBeFocused();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.scanner.numberProblems.incomplete);
  await number.fill("");
  await expect(number).toHaveAccessibleDescription(t.scanner.numberHint);
  // The last digit is wrong, and nobody has pressed anything.
  await number.pressSequentially("7 610200 337451");
  await expect(number).toHaveAccessibleDescription(new RegExp(`^${t.scanner.numberProblems.mistyped}`));
  expect(await scans(page)).toEqual([]);

  await number.fill("7 610200 337450");
  await page.getByRole("button", { name: t.scanner.enter }).click();
  await expect(number).toHaveValue("");
  await number.fill("2100000012343");
  await page.keyboard.press("Enter");
  expect(await scans(page)).toEqual([OATS, t.scanner.shopLabel]);
});

test("every state looks right", async ({ browser }) => {
  test.setTimeout(400_000);
  await db`update person set goals_visible = false`;
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByRole("heading", { name: "Zuhause" })).toBeVisible();
    await page.context().grantPermissions(["camera"]);
    await page.goto("/scannen");
    await check("off");

    const startWith = async (answer: "wait" | string) => {
      await page.reload();
      await page.evaluate((answer) => {
        navigator.mediaDevices.getUserMedia = () =>
          answer === "wait" ? new Promise(() => {}) : Promise.reject(new DOMException("", answer));
      }, answer);
      await page.getByRole("button", { name: t.scanner.start }).click();
    };
    await startWith("wait");
    await expect(page.getByRole("heading", { name: t.scanner.asking.title })).toBeVisible();
    await check("asking");
    const failures = { refused: "NotAllowedError", missing: "NotFoundError", busy: "NotReadableError" } as const;
    for (const [problem, error] of Object.entries(failures) as [keyof typeof failures, string][]) {
      await startWith(error);
      await expect(page.getByRole("heading", { name: t.scanner.problems[problem].title })).toBeVisible();
      await check(problem);
    }

    await page.reload();
    await page.evaluate(() => Object.defineProperty(navigator, "mediaDevices", { value: undefined }));
    await page.getByRole("button", { name: t.scanner.start }).click();
    await expect(page.getByRole("heading", { name: t.scanner.problems.insecure.title })).toBeVisible();
    await expect(page.getByRole("button", { name: t.error.retry })).toHaveCount(0);
    await check("insecure");

    await page.reload();
    let answer = () => {};
    await page.route("**/*.wasm", async (route) => {
      await new Promise<void>((resolve) => (answer = resolve));
      await route.abort();
    });
    await page.getByRole("button", { name: t.scanner.start }).click();
    await expect(page.getByRole("heading", { name: t.scanner.loading.title })).toBeVisible();
    await check("loading");
    // The package asks a second time in another way.
    await expect(async () => {
      answer();
      await expect(page.getByRole("heading", { name: t.scanner.problems.notLoaded.title })).toBeVisible({ timeout: 200 });
    }).toPass();
    await check("not-loaded");
    await page.unroute("**/*.wasm");

    await page.evaluate(() => {
      MediaStreamTrack.prototype.getCapabilities = () => ({ torch: true }) as MediaTrackCapabilities;
    });
    await page.getByRole("button", { name: t.error.retry }).click();
    await expect(page.getByText(OATS).nth(1)).toBeVisible();
    await check("counted");
    await expect(page.getByRole("group", { name: t.scanner.camera }).getByText(OATS)).toHaveCount(0);
    await page.getByLabel(t.scanner.number).fill("7610200337451");
    await check("reading-and-wrong-number");

    await page.reload();
    await page.evaluate(() => {
      const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        const stream = await open(constraints);
        setTimeout(() => stream.getTracks().forEach((track) => track.stop()), 300);
        return stream;
      };
    });
    await page.getByRole("button", { name: t.scanner.start }).click();
    await expect(page.getByRole("heading", { name: t.scanner.problems.dark.title })).toBeVisible();
    await check("dark");
  });
});
