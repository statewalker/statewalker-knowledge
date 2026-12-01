import { configDefaults, defineConfig } from "vitest/config";

// `pnpm test` stays browser-free; test-browser/ drives Chromium through Playwright
// (`pnpm test:browser`, vitest.browser.config.ts).
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "test-browser/**"],
    testTimeout: 60_000,
  },
});
