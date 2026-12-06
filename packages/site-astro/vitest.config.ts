import { defineConfig } from "vitest/config";

// Each test builds a fixture site with Astro: seconds, not milliseconds.
export default defineConfig({
  test: {
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
