import { type BrowserContext, expect } from "@playwright/test";

const MARK = "Against the content policy:";
const known = new WeakSet<BrowserContext>();

/**
 * Fails the running test as soon as a page does something that its content security policy forbids. `signIn`
 * and `everywhere` call it, so tests that use one of them need nothing more. It starts with the next page.
 */
export async function failOnViolations(context: BrowserContext) {
  if (known.has(context)) return;
  known.add(context);
  await context.addInitScript((mark) => {
    addEventListener("securitypolicyviolation", ({ effectiveDirective, blockedURI, sample }) =>
      console.error(mark, effectiveDirective, blockedURI, sample),
    );
  }, MARK);
  context.on("console", (message) => {
    if (message.text().startsWith(MARK)) expect.soft(message.text(), message.page()?.url()).toBe("");
  });
}

/** For a test that breaks the policy on purpose. Has to come first. */
export const allowViolations = (context: BrowserContext) => void known.add(context);
