import { expect, type Locator, type Page, test } from "@playwright/test";
import { addDays } from "@/domain/dates";
import { plural } from "@/i18n/format";
import { messages } from "@/messages";
import { savePortion } from "@/server/foods";
import { member } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { itemNamed, monday, planShopping, startList, sunday, tick } from "./shopping";
import { alert, API, bookedOf, details, gets, line, openList, place, posts, saved, sheet } from "./shopping-page";
import { foodNamed } from "./swiss-week";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH", actionTimeout: 10_000 });

const t = messages["de-CH"];
const texts = t.shopping;
let kitchen: Awaited<ReturnType<typeof createKitchen>>;

test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  await planShopping(kitchen);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const picture = async (page: Page, name: string) => {
  if (!process.env.SCREENS) return;
  // Until everything stands still.
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.SCREENS}/${name}.png` });
};
const question = (page: Page) => page.getByRole("alertdialog", { name: plural(texts.leaving.title, 1, "de-CH") });
const buyerOf = async (text: string) => (await itemNamed(kitchen.ctx, text)).settled?.by;
/** As a phone does that comes out of the pocket. */
const lookAgain = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

test.describe("signing out", () => {
  const toSignOut = async (page: Page) => {
    await page.getByRole("link", { name: t.navigation.settings }).click();
    await page.getByRole("button", { name: t.actions.signOut }).click();
  };

  test("asks nothing if everything is saved", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await line(page, "Kürbis").click();
    await saved(kitchen.ctx, "Kürbis", "bought");
    await toSignOut(page);
    await expect(page).toHaveURL("/login");
  });

  test("asks first as long as a tick is not saved, and waiting is the safe way", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await page.route(API, posts((route) => route.abort()));
    await line(page, "Kürbis").click();
    await toSignOut(page);
    await expect(question(page)).toBeVisible();
    await expect(question(page).getByRole("button", { name: texts.leaving.wait })).toBeFocused();
    // As in every question, it is at the bottom, where the thumb is.
    const topOf = async (name: string) => (await question(page).getByRole("button", { name }).boundingBox())!.y;
    expect(await topOf(texts.leaving.confirm)).toBeLessThan(await topOf(texts.leaving.wait));
    await picture(page, "sign-out-question-de");
    await question(page).getByRole("button", { name: texts.leaving.wait }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(page).toHaveURL("/einstellungen");
    await page.unroute(API);
    await page.getByRole("button", { name: texts.trouble.retry }).click();
    await saved(kitchen.ctx, "Kürbis", "bought");
    await page.getByRole("button", { name: t.actions.signOut }).click();
    await expect(page).toHaveURL("/login");
  });

  test("drops the ticks only if somebody wants that, and nobody else gets them", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await page.route(API, posts((route) => route.abort()));
    await line(page, "Kürbis").click();
    await toSignOut(page);
    await question(page).getByRole("button", { name: texts.leaving.confirm }).click();
    await expect(page).toHaveURL("/login");
    await page.unroute(API);
    await signIn({ page, t }, member);
    await expect(page).toHaveURL("/");
    await page.getByRole("link", { name: t.navigation.shopping }).click();
    await expect(line(page, "Kürbis")).not.toBeChecked();
    await page.waitForTimeout(3000);
    expect(await bookedOf("Kürbis")).toEqual([]);
    await expect(page.getByText(texts.trouble.unreachable)).toHaveCount(0);
  });

  test("keeps the ticks if it fails after somebody has gone on to another page", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await page.route(API, posts((route) => route.abort()));
    await line(page, "Kürbis").click();
    await page.getByRole("link", { name: t.navigation.settings }).click();
    let fail = () => {};
    const isAsked = new Promise<void>((asked) => {
      void page.route("**/einstellungen", posts(async (route) => {
        const failed = new Promise<void>((resolve) => (fail = resolve));
        asked();
        await failed;
        await route.abort();
      }));
    });
    await page.getByRole("button", { name: t.actions.signOut }).click();
    await question(page).getByRole("button", { name: texts.leaving.confirm }).click();
    await isAsked;
    await page.getByRole("link", { name: t.navigation.shopping }).click();
    // The page comes together with the answer.
    fail();
    await expect(page).toHaveURL("/einkauf");
    await expect(line(page, "Kürbis")).toBeChecked();
    await page.unroute(API);
    await page.getByRole("button", { name: texts.trouble.retry }).click();
    await saved(kitchen.ctx, "Kürbis", "bought");
  });

  test("without a connection keeps the ticks, as nobody was signed out", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await page.route(API, posts((route) => route.abort()));
    await line(page, "Kürbis").click();
    await page.getByRole("link", { name: t.navigation.settings }).click();
    const signOutButton = page.getByRole("button", { name: t.actions.signOut });
    // The address changes before all of the page is there.
    await expect(signOutButton).toBeVisible();
    await page.context().setOffline(true);
    await signOutButton.click();
    await question(page).getByRole("button", { name: texts.leaving.confirm }).click();
    await expect(page.getByText(t.errors.noConnection)).toBeVisible();
    await page.context().setOffline(false);
    await page.unroute(API);
    await page.getByRole("button", { name: texts.trouble.retry }).click();
    await saved(kitchen.ctx, "Kürbis", "bought");
  });
});

test.describe("after the session has ended", () => {
  const endSession = async (page: Page) => {
    await db`delete from session`;
    await page.context().clearCookies({ name: /access_token/ });
  };
  const signInBeside = async (page: Page, person?: typeof member) => {
    const opening = page.waitForEvent("popup");
    await page.getByRole("link", { name: t.login.newTab }).click();
    const beside = await opening;
    await signIn({ page: beside, t }, person);
    await expect(beside).toHaveURL("/");
    await beside.close();
    await lookAgain(page);
  };

  test("somebody else who signs in beside it does not get the ticks", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await endSession(page);
    await line(page, "Kürbis").click();
    await expect(page.getByText(texts.trouble.signedOut)).toBeVisible();
    await signInBeside(page, member);
    await expect(page.getByText(texts.trouble.otherPerson)).toBeVisible();
    await picture(page, "other-person-de");
    expect(await bookedOf("Kürbis")).toEqual([]);
    await expect(line(page, "Kürbis")).toBeChecked();
    await signInBeside(page);
    await saved(kitchen.ctx, "Kürbis", "bought");
    expect(await buyerOf("Kürbis")).toBe("Anna");
    await expect(page.getByText(texts.trouble.otherPerson)).toHaveCount(0);
  });

  test("somebody else without anything to save can load their own page", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await endSession(page);
    await expect(page.getByText(texts.trouble.signedOut)).toBeVisible({ timeout: 8000 });
    const beside = await page.context().newPage();
    await signIn({ page: beside, t }, member);
    await expect(beside).toHaveURL("/");
    await beside.close();
    await expect(page.getByText(texts.trouble.otherPerson)).toBeVisible({ timeout: 8000 });
    await page.getByRole("button", { name: texts.trouble.reload }).click();
    await expect(page.getByText(texts.trouble.otherPerson)).toHaveCount(0);
    await line(page, "Kürbis").click();
    await saved(kitchen.ctx, "Kürbis", "bought");
    expect(await buyerOf("Kürbis")).toBe("Beat");
  });

  test("the browser still asks before it drops them once somebody else has signed in", async ({ page }) => {
    const isAskedOnClosing = async () => {
      const asked = page.waitForEvent("dialog", { timeout: 3000 }).then(async (dialog) => (await dialog.dismiss(), dialog.type()), () => null);
      await page.close({ runBeforeUnload: true });
      return asked;
    };
    await openList(page, kitchen.ctx);
    await endSession(page);
    await line(page, "Kürbis").click();
    await expect(page.getByText(texts.trouble.signedOut)).toBeVisible();
    await page.getByRole("link", { name: t.navigation.recipes }).click();
    await expect(page).toHaveURL("/login");
    expect(await isAskedOnClosing()).toBe("beforeunload");
    await page.getByLabel(t.fields.email).fill(member.email);
    await page.getByLabel(t.fields.password, { exact: true }).fill(member.password);
    await page.getByRole("button", { name: t.login.submit }).click();
    await expect(page).toHaveURL("/");
    expect(await isAskedOnClosing()).toBe("beforeunload");
    await page.getByRole("link", { name: t.navigation.shopping }).click();
    await expect(line(page, "Kürbis")).not.toBeChecked();
    expect(await bookedOf("Kürbis")).toEqual([]);
  });

  test("whoever goes on in the app and signs in there loses nothing either", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await endSession(page);
    await line(page, "Kürbis").click();
    await expect(page.getByText(texts.trouble.signedOut)).toBeVisible();
    await page.getByRole("link", { name: t.navigation.recipes }).click();
    await expect(page).toHaveURL("/login");
    await page.getByLabel(t.fields.email).fill("anna@example.ch");
    await page.getByLabel(t.fields.password, { exact: true }).fill(member.password);
    await page.getByRole("button", { name: t.login.submit }).click();
    await expect(page).toHaveURL("/");
    await saved(kitchen.ctx, "Kürbis", "bought");
    expect(await bookedOf("Kürbis")).toHaveLength(1);
  });

  test("a tick survives that the session has ended with a lost answer", async ({ page }) => {
    await openList(page, kitchen.ctx);
    const context = page.context();
    await context.clearCookies({ name: /access_token/ });
    const before = await context.cookies();
    let isLost = false;
    await page.route(API, posts(async (route) => {
      if (isLost) return route.fallback();
      isLost = true;
      await route.fetch();
      // The browser has never seen the new cookies, and comes back when the old ones no longer count.
      await context.clearCookies();
      await context.addCookies(before);
      await db`update session set rotated_at = rotated_at - interval '1 minute'`;
      await route.abort();
    }));
    await line(page, "Kürbis").click();
    await expect(page.getByText(texts.trouble.signedOut)).toBeVisible();
    await expect(line(page, "Kürbis")).toBeChecked();
    await signInBeside(page);
    await expect(page.getByText(texts.trouble.signedOut)).toHaveCount(0);
    expect(await bookedOf("Kürbis")).toHaveLength(1);
    await expect(line(page, "Kürbis")).toBeChecked();
  });
});

test("an amount that is corrected twice on a slow line counts once", async ({ page }) => {
  await openList(page, kitchen.ctx);
  await page.route(API, posts(async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  }));
  await details(page, "Kürbis").click();
  await sheet(page).getByLabel(texts.grams).fill("200");
  await sheet(page).getByRole("button", { name: /gekauft$/ }).click();
  await expect.poll(() => bookedOf("Kürbis")).toEqual([200]);
  await expect(page.getByRole("checkbox", { name: /^Kürbis/ })).toHaveCount(2);
  const ticked = page.locator("li:has([aria-checked=true])", { hasText: "Kürbis" }).getByRole("button", { name: /mehr zu Kürbis/i });
  for (const grams of ["300", "500"]) {
    await ticked.click();
    await sheet(page).getByLabel(texts.grams).fill(grams);
    await sheet(page).getByRole("button", { name: texts.changeAmount }).click();
    await expect(sheet(page)).toHaveCount(0);
  }
  await expect.poll(() => bookedOf("Kürbis"), { timeout: 15_000 }).toEqual([500]);
  await page.waitForTimeout(2000);
  expect(await bookedOf("Kürbis")).toEqual([500]);
  await expect(alert(page)).toHaveCount(0);
});

test("a tap right after somebody else's tick does not undo it", async ({ page }) => {
  await openList(page, kitchen.ctx);
  const tapped = line(page, "Kürbis").evaluate(
    (element: HTMLElement) =>
      new Promise<void>((done) => {
        new MutationObserver((_, observer) => {
          if (element.ariaChecked !== "true") return;
          observer.disconnect();
          setTimeout(() => (element.click(), done()), 150);
        }).observe(element, { attributes: true });
      }),
  );
  await tick(kitchen.ctx, "Kürbis");
  await tapped;
  await page.waitForTimeout(1000);
  expect(await bookedOf("Kürbis")).toHaveLength(1);
  await expect(line(page, "Kürbis")).toBeChecked();
  // Whoever wants to take it back can do so a moment later.
  await line(page, "Kürbis").click();
  await saved(kitchen.ctx, "Kürbis", "needed");
});

test("that the list cannot be read is no news on another page", async ({ page }) => {
  await openList(page, kitchen.ctx);
  await page.route(API, (route) => route.abort());
  await expect(page.getByText(texts.trouble.unreachable)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: t.navigation.week }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByText(texts.trouble.unreachable)).toHaveCount(0);
});

test("a tick that comes too late for its list says so and shows the new one", async ({ page }) => {
  await openList(page, kitchen.ctx);
  await page.route(API, gets((route) => route.abort()));
  await startList(kitchen.ctx);
  // Somebody has bought a part of it with the new list.
  await tick(kitchen.ctx, "Kürbis", "bought", 100);
  await line(page, "Kürbis").click();
  await expect(alert(page)).toContainText(`Kürbis${texts.refusals.not_needed}`);
  const both = page.getByRole("checkbox", { name: /^Kürbis/ });
  await expect(both).toHaveCount(2);
  await expect(both.first()).toContainText(texts.extra);
  await expect(both.first()).not.toBeChecked();
  expect(await bookedOf("Kürbis")).toEqual([100]);
});

test.describe("what is ticked without reception, while there is a new list", () => {
  /** Another phone starts the list after these taps, and before they arrive. */
  const late = async (page: Page, tap: () => Promise<void>, elsewhere = async () => {}) => {
    await openList(page, kitchen.ctx);
    await page.route(API, (route) => route.abort());
    await tap();
    await startList(kitchen.ctx);
    await elsewhere();
    await page.unroute(API);
    await lookAgain(page);
    await expect(page.getByText(texts.trouble.unreachable)).toHaveCount(0);
  };
  const buyAndCorrect = (page: Page) => async () => {
    for (const [grams, name] of [["750", /gekauft$/], ["300", texts.changeAmount]] as const) {
      await details(page, "Kürbis").click();
      await sheet(page).getByLabel(texts.grams).fill(grams);
      await sheet(page).getByRole("button", { name }).click();
      await expect(sheet(page)).toHaveCount(0);
    }
  };

  test("and taken back says that it still counts, and where to take it back", async ({ page }) => {
    await late(page, async () => {
      await line(page, "Kürbis").click();
      await line(page, "Kürbis").click();
    });
    await expect(alert(page)).toContainText(`Kürbis${texts.refusals.list_closed}`);
    expect(await bookedOf("Kürbis")).toHaveLength(1);
    await page.getByRole("button", { name: t.actions.dismiss }).click();
    await page.getByRole("region", { name: texts.settled }).getByRole("checkbox", { name: /^Kürbis/ }).click();
    await saved(kitchen.ctx, "Kürbis", "needed");
    expect(await bookedOf("Kürbis")).toEqual([]);
  });

  test("and corrected counts once, with the last amount", async ({ page }) => {
    await late(page, buyAndCorrect(page));
    await expect.poll(() => bookedOf("Kürbis")).toEqual([300]);
    await expect(alert(page)).toHaveCount(0);
  });

  test("and corrected, although somebody else has bought it, says so once", async ({ page }) => {
    await late(page, buyAndCorrect(page), async () => {
      const [beat] = await db`select id from person where name = ${member.name}`;
      await tick({ ...kitchen.ctx, personId: beat!.id }, "Kürbis");
    });
    await expect(page.getByText(texts.refusals.not_needed)).toHaveCount(1);
    await expect(alert(page)).toContainText(`Kürbis${texts.refusals.not_needed}`);
    expect(await bookedOf("Kürbis")).toHaveLength(1);
  });
});

test("a tap while the lines move counts for the one that stood there", async ({ page }) => {
  await openList(page, kitchen.ctx);
  await line(page, "Broccoli").click();
  const box = (await line(page, "Karotte").boundingBox())!;
  await page.waitForFunction(() => document.querySelector("[data-leaving]"), undefined, { polling: "raf", timeout: 10_000 });
  await page.touchscreen.tap(box.x + 60, box.y + box.height / 2);
  await expect(line(page, "Karotte")).toBeChecked();
  await saved(kitchen.ctx, "Karotte", "bought");
  await expect(page.locator("main [aria-checked=true]")).toHaveCount(2);
});

test.describe("while the lines move, what lies above them takes its own taps:", () => {
  /** Taps there as soon as the lines behind it move, as somebody does who has aimed before. */
  const tapWhileMoving = async (page: Page, target: Locator) => {
    const box = (await target.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const hasLineBehind = await page.evaluate(
      ([x, y]) => [...document.querySelectorAll("[data-line]")].some((line) => {
        const { left, right, top, bottom } = line.getBoundingClientRect();
        return x! > left && x! < right && y! > top && y! < bottom;
      }),
      [x, y],
    );
    expect(hasLineBehind).toBe(true);
    await page.waitForFunction(() => document.querySelector("[data-leaving]"), undefined, { polling: "raf", timeout: 10_000 });
    await page.touchscreen.tap(x, y);
  };
  const ticked = (page: Page) => page.locator("main [aria-checked=true]");

  test("the details", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await line(page, "Broccoli").click();
    await details(page, "Kürbis").click();
    await page.waitForTimeout(400);
    await tapWhileMoving(page, sheet(page).getByRole("button", { name: /gekauft$/ }));
    await expect(sheet(page)).toHaveCount(0);
    await saved(kitchen.ctx, "Kürbis", "bought");
    await expect(ticked(page)).toHaveCount(2);
  });

  test("the way out of the details", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await line(page, "Broccoli").click();
    await details(page, "Karotte").click();
    await page.waitForTimeout(400);
    await tapWhileMoving(page, sheet(page).getByRole("button", { name: t.actions.close }));
    await expect(sheet(page)).toHaveCount(0);
    await expect(ticked(page)).toHaveCount(1);
  });

  test("the button for something else", async ({ page }) => {
    await openList(page, kitchen.ctx);
    await line(page, "Kürbis").click();
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("main button")].at(-1)!.getBoundingClientRect();
      const behind = [...document.querySelectorAll("[data-line]")].at(-3)!.getBoundingClientRect();
      scrollBy(0, behind.top + behind.height / 2 - button.top - button.height / 2);
    });
    await tapWhileMoving(page, page.getByRole("button", { name: texts.note }));
    await expect(page.locator("main input:focus")).toBeVisible();
    await expect(ticked(page)).toHaveCount(1);
    await expect(sheet(page)).toHaveCount(0);
  });
});

test("that a list has ended waits until nobody taps", async ({ page }) => {
  await openList(page, kitchen.ctx);
  const before = await place(page, "Lauch");
  await line(page, "Broccoli").click();
  await page.route(API, gets(async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), hasEnded: true } });
  }));
  await lookAgain(page);
  const card = page.getByRole("heading", { name: /^Diese Liste ging bis/ });
  await page.waitForTimeout(1500);
  expect(await place(page, "Lauch")).toBe(before);
  await expect(card).toHaveCount(0);
  await expect(card).toBeVisible({ timeout: 8000 });
});

test("the keyboard finds the end of the list after the last tick", async ({ page }) => {
  await startList(kitchen.ctx);
  await db`delete from planned_meal`;
  await db`update food_pref set regular = false`;
  await startList(kitchen.ctx, undefined, ["Kerzen"]);
  await page.goto("/einkauf");
  await line(page, "Kerzen").focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("status").filter({ hasText: texts.done.title })).toBeFocused({ timeout: 8000 });
});

test("what is counted in pieces is bought in whole ones", async ({ page }) => {
  const leek = await foodNamed("Lauch");
  await startList(kitchen.ctx);
  await savePortion(kitchen.ctx, leek, "stueck", 150);
  const [{ needed }] = (await db`select grams as needed from shopping_item where food_id = ${leek}`) as unknown as [{ needed: number }];
  const pieces = Math.floor(needed / 150 - 0.15 + 1e-9) + 1;
  await page.goto("/einkauf");
  const amount = new RegExp(`^${pieces}.Stück \\(${pieces * 150}.g\\)`);
  await expect(page.getByRole("button", { name: new RegExp(`${amount.source}, mehr zu Lauch`) })).toBeVisible();
  await details(page, "Lauch").click();
  const larger = sheet(page).getByRole("group", { name: texts.larger }).getByRole("button");
  await expect(larger).toHaveText([1, 2, 3].map((more) => new RegExp(`^${pieces + more}.Stück`)));
  await picture(page, "whole-pieces-item-de");
  await page.keyboard.press("Escape");
  await picture(page, "whole-pieces-de");
  await line(page, "Lauch").click();
  await expect.poll(() => bookedOf("Lauch")).toEqual([pieces * 150]);
  await expect(line(page, "Lauch")).toHaveCount(1);
});

test("before a new list, a request without an answer is told, and does not stand in the way", async ({ page }) => {
  await page.goto("/einkauf/check");
  let isHanging = true;
  await page.route("**/einkauf/check**", posts(async (route) => {
    // Those that hang get neither an answer nor an error.
    if (!isHanging) await route.continue();
  }));
  const submit = page.getByRole("button", { name: t.newList.submit });
  const late = page.getByText(t.late.press);
  for (const name of ["Lauch", "Kürbis", "Broccoli"]) {
    await page.getByRole("group", { name, exact: true }).getByRole("button", { name: t.newList.none, exact: true }).click();
  }
  await submit.click();
  await expect(alert(page)).toHaveText(t.errors.unconfirmed, { timeout: 13_000 });
  // Not only once all three have waited.
  await expect(submit).toBeVisible({ timeout: 2000 });
  await picture(page, "new-list-no-answer");

  // The answers stand in nobody's way, and the list gets no answer either.
  await submit.click();
  await expect(submit).toHaveCount(0);
  await expect(late).toBeVisible({ timeout: 13_000 });
  await expect(submit).toBeVisible();
  await picture(page, "new-list-late");
  isHanging = false;
  await submit.click();
  await expect(page).toHaveURL("/einkauf");
  await expect(line(page, "Lauch")).toBeVisible();
});

test("another last day whose answer does not come says so, on the list and in the sheet", async ({ page }) => {
  await startList(kitchen.ctx, addDays(sunday, -2));
  await db`update shopping_list set created_at = ${`${addDays(monday, -2)}T08:00:00Z`} where closed_at is null`;
  await page.goto("/einkauf");
  let isHanging = true;
  await page.route("**/einkauf", posts(async (route) => {
    if (!isHanging) await route.continue();
  }));
  await page.getByRole("button", { name: /verlängern/ }).click();
  await expect(page.locator("main").getByText(t.late.press)).toBeVisible({ timeout: 13_000 });
  await picture(page, "extend-late");
  await page.getByRole("button", { name: texts.changeLastDay }).click();
  await sheet(page).locator("label").filter({ has: page.getByRole("radio", { name: /Donnerstag/ }) }).click();
  const save = sheet(page).getByRole("button", { name: t.actions.save });
  await save.click();
  await expect(sheet(page).getByText(t.late.press)).toBeVisible({ timeout: 13_000 });
  await picture(page, "last-day-late");
  isHanging = false;
  await save.click();
  await expect(sheet(page)).toHaveCount(0);
  expect(await db`select end_date::text as "endDate" from shopping_list where closed_at is null`).toEqual([{ endDate: addDays(monday, 3) }]);
});

test("an amount that was cleared is asked for before the list is made", async ({ page }) => {
  await page.goto("/einkauf/check");
  const answer = (name: string) => page.getByRole("group", { name: "Kartoffel", exact: true }).getByRole("button", { name, exact: true });
  await answer(t.newList.enough).click();
  await answer(t.newList.some).click();
  const field = page.getByLabel(t.newList.howMuch);
  await field.fill("");
  await page.getByRole("button", { name: t.newList.submit }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription(t.newList.amountNeeded);
  await expect(page).toHaveURL(/check/);
  await field.fill("150");
  await page.getByRole("button", { name: t.newList.submit }).click();
  await expect(page).toHaveURL("/einkauf");
});
