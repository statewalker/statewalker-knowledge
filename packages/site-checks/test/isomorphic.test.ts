// The static checks run in a browser tab (the generator runs them in any host): they bundle for `platform: "browser"` with no Node built-in.
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { expect, it } from "vitest";

it("bundles the static checks for the browser without a node:* import", async () => {
  const nodeImports: string[] = [];
  const result = await esbuild.build({
    entryPoints: [fileURLToPath(new URL("../src/index.ts", import.meta.url))],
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
