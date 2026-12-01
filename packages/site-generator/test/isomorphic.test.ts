// The core and its browser host run in a tab: they bundle for `platform: "browser"` with no Node
// built-in.
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { expect, it } from "vitest";

it("bundles the core and the browser host for the browser without a node:* import", async () => {
  const nodeImports: string[] = [];
  const result = await esbuild.build({
    entryPoints: ["../src/index.ts", "../src/hosts/browser.ts"].map((p) =>
      fileURLToPath(new URL(p, import.meta.url)),
    ),
    outdir: "out",
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    write: false,
    logLevel: "silent",
    plugins: [
      {
        name: "no-node-builtins",
        setup(build) {
          build.onResolve({ filter: /^node:/ }, (args) => {
            nodeImports.push(`${args.path} (from ${args.importer})`);
            return { path: args.path, external: true };
          });
        },
      },
    ],
  });
  expect(result.errors).toEqual([]);
  expect(nodeImports).toEqual([]);
}, 60_000);
