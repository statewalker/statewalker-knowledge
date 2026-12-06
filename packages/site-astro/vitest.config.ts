import { configDefaults, defineConfig } from "vitest/config";

// Each test builds a fixture site with Astro: seconds, not milliseconds. `pnpm test` stays
// browser-free; test-browser/ drives Chromium (`pnpm test:browser`, vitest.browser.config.ts).
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "test-browser/**"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
