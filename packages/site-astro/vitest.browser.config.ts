import { defineConfig } from "vitest/config";

// Runs test-browser/*.browser.test.ts under Node: Playwright drives a real Chromium from there.
export default defineConfig({
  test: {
    include: ["test-browser/**/*.browser.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 300_000,
    fileParallelism: false,
  },
});
