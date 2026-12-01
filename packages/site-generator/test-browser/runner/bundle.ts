// Bundles the Seam 1 suite and the browser host for a Chromium tab (`platform: "browser"`):
// `vitest` becomes vitest-shim.ts, test/seam-env.ts becomes seam-env.browser.ts and
// test/demo-repo.ts the demo project's files embedded. Any other `node:*` import is reported.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { readTree } from "../../test/demo-repo.ts";

const here = dirname(fileURLToPath(import.meta.url));
const testDir = resolve(here, "../../test");
/** The suite run in both Node and Chromium (Seam 1). */
export const SEAM1_FILES = [
  "generate.test.ts",
  "seo.test.ts",
  "statistics.test.ts",
  "content.test.ts",
  "api-reference.test.ts",
  "init.test.ts",
];

/**
 * `platform: "browser"`: the page's script. `platform: "node"`: the same suite files collected by
 * the same shim under Node, packages left external, exporting `listCollected` (the tests' names).
 */
export async function bundleSeam1(
  platform: "browser" | "node" = "browser",
): Promise<{ code: Uint8Array; nodeImports: string[] }> {
  const nodeImports: string[] = [];
  const shim = join(here, "vitest-shim.ts");
  const browser = platform === "browser";
  const contents = [
    browser ? `import "./entry.ts";` : `export { listCollected } from ${JSON.stringify(shim)};`,
    ...SEAM1_FILES.flatMap((f) => [
      `import "seam1-mark:${f}";`,
      `import ${JSON.stringify(join(testDir, f))};`,
    ]),
  ].join("\n");
  const result = await esbuild.build({
    stdin: { contents, resolveDir: here, sourcefile: "seam1.ts", loader: "ts" },
    bundle: true,
    format: "esm",
    platform,
    packages: browser ? undefined : "external",
    target: "es2022",
    write: false,
    logLevel: "silent",
    plugins: [
      {
        name: "seam1",
        setup(build) {
          build.onResolve({ filter: /^seam1-mark:/ }, (args) => ({
            path: args.path.slice("seam1-mark:".length),
            namespace: "seam1-mark",
          }));
          build.onLoad({ filter: /.*/, namespace: "seam1-mark" }, (args) => ({
            contents: `import { enterFile } from ${JSON.stringify(shim)};\nenterFile(${JSON.stringify(args.path)});\n`,
            resolveDir: here,
            loader: "ts",
          }));
          build.onResolve({ filter: /^vitest$/ }, (args) =>
            args.importer === shim ? undefined : { path: shim },
          );
          if (!browser) return;
          build.onResolve({ filter: /\/seam-env\.ts$/ }, () => ({
            path: join(here, "seam-env.browser.ts"),
          }));
          build.onResolve({ filter: /\/demo-repo\.ts$/ }, () => ({
            path: "demo-repo",
            namespace: "seam1-demo",
          }));
          build.onLoad({ filter: /.*/, namespace: "seam1-demo" }, () => ({
            contents: `export const DEMO_REPO = ${JSON.stringify(readTree(join(testDir, "fixtures/demo-repo")))};`,
            loader: "js",
          }));
          build.onResolve({ filter: /^node:/ }, (args) => {
            nodeImports.push(`${args.path} (from ${args.importer})`);
            return { path: args.path, external: true };
          });
        },
      },
    ],
  });
  return { code: result.outputFiles[0]!.contents, nodeImports };
}
