import { defineConfig } from "vitest/config";

// Runs test-browser/*.browser.test.ts under Node: Playwright drives a real Chromium from there
// (not vitest's browser mode). Kept apart so `pnpm test` never launches a browser.
export default defineConfig({
  test: {
    include: ["test-browser/**/*.browser.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 300_000,
  },
});
