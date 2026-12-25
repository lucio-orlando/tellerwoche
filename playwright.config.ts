import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  use: {
    baseURL: "http://localhost:3000",
    // Phone size: the app is used on phones first.
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  },
});
