import { defineConfig } from "@playwright/test";

// The guide is only files, so its tests need neither the app nor a database. `npm run guide` has to come first.
export default defineConfig({
  testDir: ".",
  fullyParallel: true,
  use: { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" },
});
