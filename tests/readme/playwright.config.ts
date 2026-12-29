import { defineConfig } from "@playwright/test";
import tests from "../../playwright.config";

// Not part of the browser tests: this one only takes the pictures of the README and the guide, see pictures.spec.ts.
export default defineConfig(tests, {
  testDir: ".",
  outputDir: "../../test-results",
  globalSetup: "../e2e/global-setup.ts",
});
