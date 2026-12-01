#!/usr/bin/env -S node --experimental-strip-types --no-warnings
/**
 * Node host of the site generator: wires NodeFilesApi instances, esbuild-wasm and the theme
 * package to the core, which itself imports nothing from Node.
 *
 *   site-generator build [project-dir] [--out dist] [--cache dir] [--preview]
 *
 * `--preview` marks the build `noindex` (meta, `X-Robots-Tag`, `Disallow: /`) and drops statistics.
 * `project-dir` (default: the current directory) holds `site/`. The static checks of
 * `@statewalker/site-checks` run first. Exits 1 when the checks or the build report
 * problems, 2 on a usage error.
 */
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { runTypedoc } from "@statewalker/site-api-reference/typedoc";
import { checkSource } from "@statewalker/site-checks";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import * as esbuild from "esbuild-wasm";
import { generate } from "../core/generate.ts";
import { outDirRefusal } from "./out-dir.ts";

const USAGE = "usage: site-generator build [project-dir] [--out dir] [--cache dir] [--preview]";
const require = createRequire(import.meta.url);

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", default: "dist" },
    cache: { type: "string" },
    preview: { type: "boolean", default: false },
  },
});
const [command, projectArg = "."] = positionals;
if (command !== "build" || positionals.length > 2) {
  console.error(USAGE);
  process.exit(2);
}

const folder = (dir: string) => {
  mkdirSync(dir, { recursive: true });
  return new NodeFilesApi({ rootDir: dir });
};
const outDir = resolve(values.out as string);
const refusal = outDirRefusal(outDir, resolve(projectArg), process.cwd());
if (refusal) {
  console.error(`site-generator: ${refusal}`);
  process.exit(2);
}
rmSync(outDir, { recursive: true, force: true });
const t0 = Date.now();
const { pages, problems } = await generate({
  source: new NodeFilesApi({ rootDir: resolve(projectArg) }),
  out: folder(outDir),
  theme: new NodeFilesApi({
    rootDir: dirname(require.resolve("@statewalker/site-theme/package.json")),
  }),
  cache: folder(
    resolve(values.cache ?? join(homedir(), ".cache/statewalker-site-generator/packages")),
  ),
  esbuild,
  preview: values.preview as boolean,
  check: checkSource,
  typedoc: (dir) => runTypedoc(resolve(projectArg, dir)),
});
for (const p of problems) console.error(`✗ ${p.page}: ${p.message}`);
const cells = pages.reduce((n, p) => n + p.cells.length, 0);
console.log(
  `${problems.length ? "✗" : "✓"} build: ${pages.length} pages, ${cells} live cells, ` +
    `${problems.length} problems, ${((Date.now() - t0) / 1000).toFixed(1)} s` +
    (problems.length ? "" : ` → ${outDir}`),
);
process.exit(problems.length ? 1 : 0);
