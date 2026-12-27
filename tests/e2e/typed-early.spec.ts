import { expect, type Page, test } from "@playwright/test";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { startList } from "./shopping";
import { cookbook } from "./swiss-week";

// On a slow connection, somebody can see a page and type into it before its scripts are there.

test.use({ locale: "de-CH" });

const t = messages["de-CH"];
/** Whatever was typed before, the tap comes once the scripts have taken over: until then, a button does nothing. */
const press = async (page: Page, name: string) => {
  const button = page.getByRole("main").getByRole("button", { name, exact: true });
  await expect.poll(() => button.evaluate((element) => Object.keys(element).some((key) => key.startsWith("__reactProps")))).toBe(true);
  await button.click();
};

const FIELDS: { path: string; field: string; typed: string; counts: (page: Page) => Promise<void> }[] = [
  {
    path: "/vorrat",
    field: t.stock.search,
    typed: "Omas Granola",
    counts: (page) => expect(page.getByText(fill(t.stock.nothingFound, { search: "Omas Granola" }))).toBeVisible(),
  },
  { path: "/rezepte", field: t.recipes.search, typed: "Fondue", counts: (page) => expect(page).toHaveURL(/suche=Fondue/) },
  {
    path: "/einkauf",
    field: t.shopping.add,
    typed: "Kerzen",
    counts: async (page) => {
      await press(page, t.shopping.addSubmit);
      await expect(page.getByRole("main").getByText("Kerzen")).toBeVisible();
    },
  },
  {
    path: "/scannen",
    field: t.scanner.number,
    typed: "7610000000000",
    counts: (page) => expect(page.getByLabel(t.scanner.number)).toHaveAccessibleDescription(new RegExp(t.scanner.numberProblems.mistyped)),
  },
  {
    path: "/einstellungen/gewicht",
    field: t.weight.field,
    typed: "71.5",
    counts: async (page) => {
      await press(page, t.actions.save);
      await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: "71.5" })).toBeVisible();
    },
  },
];

test.beforeEach(async ({ page }) => {
  const { ctx } = await createKitchen();
  await cookbook(ctx);
  await startList(ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

/** Opens a page without its scripts. They come when somebody calls the answer. */
async function openWithoutScripts(page: Page, path: string) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.unrouteAll();
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  return release;
}

for (const { path, field, typed, counts } of FIELDS) {
  test(`what is typed on ${path} before the scripts are there counts as well`, async ({ page }) => {
    const release = await openWithoutScripts(page, path);
    // The shopping list has one for phones and one for wide screens.
    await page.getByLabel(field, { exact: true }).filter({ visible: true }).fill(typed);
    release();
    await counts(page);
  });
}

test("a tap in the moment when the scripts take over finds what was typed before", async ({ page }) => {
  // React leaves some of its work for a later turn. On a slow phone, there is time for a tap in between.
  const TURN = 150;
  await page.addInitScript((turn) => {
    const { postMessage } = MessagePort.prototype;
    MessagePort.prototype.postMessage = function (this: MessagePort, message: unknown) {
      setTimeout(() => postMessage.call(this, message), turn);
    };
  }, TURN);
  const answers: string[] = [];
  // Less than a turn apart, so that none is left out.
  for (const pause of [0, 100, 200, 300, 400, 500]) {
    const release = await openWithoutScripts(page, "/einstellungen/gewicht");
    const field = page.getByLabel(t.weight.field, { exact: true });
    await field.fill("71.5");
    const answer = field.evaluate(async (input: HTMLInputElement, pause) => {
      const sleep = (time: number) => new Promise((resolve) => setTimeout(resolve, time));
      const button = input.form!.querySelector<HTMLButtonElement>("[type=submit]")!;
      const words = button.textContent;
      // As long as nobody answers, the browser would load the page again.
      input.form!.addEventListener("submit", (event) => event.preventDefault());
      // This is how React marks what it is taking over.
      while (!Object.keys(input).some((key) => key.startsWith("__reactProps"))) await sleep(1);
      await sleep(pause);
      button.click();
      for (let waited = 0; waited < 600; waited += 10) {
        if (button.textContent !== words) return "saves";
        await sleep(10);
      }
      return input.getAttribute("aria-invalid") === "true" ? "calls it wrong" : "none";
    }, pause);
    release();
    answers.push(await answer);
  }
  expect(answers).not.toContain("calls it wrong");
  expect(answers).toContain("saves");
});
