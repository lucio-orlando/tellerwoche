import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // A test that times out keeps running and disturbs the next one. Password hashing is slow on
    // purpose, so a busy machine needs far more than the usual 5 seconds.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
