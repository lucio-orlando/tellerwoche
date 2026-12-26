import { expect, test } from "@playwright/test";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { createHousehold, signIn } from "./household";
import { isInside, lookThrough, VIEWS } from "./views";

const LARGE_AND_NARROW = { name: "a very small phone with text at 200 %", width: 320, height: 568, text: 200 };

test("every word of the navigation stands whole on one line, in every language and on every phone", async ({ browser }) => {
  test.setTimeout(90_000);
  await createHousehold();
  for (const locale of LOCALES) {
    const t = messages[locale];
    const context = await browser.newContext({ locale });
    const page = await context.newPage();
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    for (const { name, width, height, text } of [...VIEWS, LARGE_AND_NARROW]) {
      const view = await context.newPage();
      await lookThrough(view, { name, width, height, text });
      await view.goto("/einstellungen");
      const navigation = view.getByRole("navigation", { name: t.navigation.label });
      await view.evaluate(() => document.fonts.ready);
      const labels = await navigation.getByRole("link").evaluateAll((links) =>
        links.map((link) => {
          const label = link.lastElementChild!;
          const range = document.createRange();
          range.selectNodeContents(label);
          const { left, right } = range.getBoundingClientRect();
          return { text: label.textContent, lines: range.getClientRects().length, left, right };
        }),
      );
      const { label: _label, ...names } = t.navigation;
      expect(labels.map(({ text }) => text), name).toEqual(Object.values(names));
      expect(labels.filter(({ lines }) => lines !== 1), `${locale}, ${name}`).toEqual([]);
      // Two words must not look like one.
      const gaps = labels.slice(1).map(({ left }, index) => left - labels[index]!.right);
      expect(Math.min(...gaps), `${locale}, ${name}: ${gaps}`).toBeGreaterThan(3);
      await isInside(view, "nav");
      if (process.env.SCREENS) {
        await view.screenshot({ path: `${process.env.SCREENS}/navigation-${locale}-${width}-${text}.png`, clip: { x: 0, y: height - 140, width, height: 140 } });
      }
      await view.close();
    }
    await context.close();
  }
});
