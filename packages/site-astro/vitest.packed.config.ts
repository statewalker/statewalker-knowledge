import { defineConfig } from "vitest/config";

// Runs test-packed/: the kit and site-api-reference packed, installed with npm outside the
// workspace, and run as a user runs them (`pnpm test:packed`; needs the npm registry).
export default defineConfig({
  test: {
    include: ["test-packed/**/*.test.ts"],
    testTimeout: 300_000,
    hookTimeout: 600_000,
    fileParallelism: false,
  },
});
