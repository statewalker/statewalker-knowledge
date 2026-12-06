import { configDefaults, defineConfig } from "vitest/config";

// Each test builds a fixture site with Astro: seconds, not milliseconds. `pnpm test` stays
// browser-free; test-browser/ drives Chromium (`pnpm test:browser`, vitest.browser.config.ts),
// test-packed/ installs the packed kit with npm (`pnpm test:packed`).
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "test-browser/**", "test-packed/**"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
