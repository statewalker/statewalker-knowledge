import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/runtime/index.ts", "src/node/index.ts", "src/cli.ts"],
});
