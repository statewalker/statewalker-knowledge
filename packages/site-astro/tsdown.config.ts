import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    content: "src/content.ts",
    landing: "src/landing.ts",
    seo: "src/seo.ts",
    cli: "src/cli.ts",
    check: "src/check/index.ts",
    api: "src/generators/api.ts",
  },
  deps: {
    neverBundle: [
      /^astro/,
      /^@astrojs\//,
      /^@tailwindcss\//,
      /^@observablehq\//,
      /^satteri/,
      /^vite/,
      /^playwright/,
      /^@statewalker\/site-api-reference/,
    ],
  },
});
