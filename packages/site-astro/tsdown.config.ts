import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/content.ts", "src/landing.ts", "src/cli.ts"],
  deps: { neverBundle: [/^astro/, /^@astrojs\//, /^@observablehq\//, /^satteri/, /^vite/] },
});
