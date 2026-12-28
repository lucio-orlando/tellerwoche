import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, expect, type Page } from "@playwright/test";
import { LOCALES, type Locale } from "@/i18n/locale";
import { type Messages, messages } from "@/messages";
import { APP_URL } from "./app";
import { db } from "./db";
import { failOnViolations } from "./policy";

const BROWSER_LANGUAGES: Record<Locale, string> = { "de-CH": "de-DE", en: "en-US", es: "es-MX", fr: "fr-CH", it: "it-CH" };
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };

export type Visit = { page: Page; t: Messages; check: (name: string) => Promise<void> };

/**
 * Opens the app in every language, size and colour scheme. `check` examines the open screen, and
 * saves a picture of it if SCREENS names a folder.
 */
export async function everywhere(browser: Browser, visit: (visit: Visit) => Promise<void>, appUrl = APP_URL) {
  for (const locale of LOCALES) {
    for (const [size, viewport] of Object.entries(SIZES)) {
      for (const colorScheme of ["light", "dark"] as const) {
        await db`truncate rate_limit`;
        const isMobile = size === "phone";
        const context = await browser.newContext({
          baseURL: appUrl,
          // Only a test itself serves https, with a certificate that nobody knows.
          ignoreHTTPSErrors: appUrl.startsWith("https:"),
          locale: BROWSER_LANGUAGES[locale],
          viewport,
          colorScheme,
          isMobile,
          hasTouch: isMobile,
          // Colours are measured at once, not halfway through a transition.
          reducedMotion: "reduce",
        });
        await failOnViolations(context);
        const page = await context.newPage();
        const foreign: string[] = [];
        page.on("request", (request) => {
          if (new URL(request.url()).origin !== appUrl) foreign.push(request.url());
        });

        const check = async (name: string) => {
          const where = `${name}, ${locale}, ${size}, ${colorScheme}`;
          expect(await page.locator("html").getAttribute("lang"), where).toBe(locale);
          await expect(page, where).toHaveTitle(/Tellerwoche/);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(overflow, `${where}: scrolls sideways`).toBeLessThanOrEqual(0);
          // The title has been looked at above, with patience: while a page comes again, it is gone for an instant.
          const { violations } = await new AxeBuilder({ page }).disableRules(["document-title"]).analyze();
          const problems = violations.flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`));
          expect(problems, where).toEqual([]);
          expect(foreign, `${where}: asks another host`).toEqual([]);
          if (process.env.SCREENS) {
            await page.screenshot({ path: `${process.env.SCREENS}/${name}-${locale}-${size}-${colorScheme}.png`, animations: "disabled" });
          }
        };
        await visit({ page, t: messages[locale], check });
        await context.close();
      }
    }
  }
}
