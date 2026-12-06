import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/index.ts", typedoc: "src/typedoc.ts" },
  deps: { neverBundle: [/^typedoc/, /^typescript/, /^markdown-it/] },
});
