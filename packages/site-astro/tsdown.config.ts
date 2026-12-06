import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    content: "src/content.ts",
    landing: "src/landing.ts",
    cli: "src/cli.ts",
    check: "src/check/index.ts",
  },
  deps: {
    neverBundle: [/^astro/, /^@astrojs\//, /^@observablehq\//, /^satteri/, /^vite/, /^playwright/],
  },
});
