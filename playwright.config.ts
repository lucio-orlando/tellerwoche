import { defineConfig } from "@playwright/test";
import { APP_URL } from "./tests/e2e/app";

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  // All tests share one app and one household.
  workers: 1,
  use: {
    baseURL: APP_URL,
    // Phone size: the app is used on phones first.
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    // On Linux, letters on a coarse screen like this one are as wide as whole pixels. On the fine screen of a phone, they never are.
    launchOptions: { args: ["--font-render-hinting=none"] },
  },
});
