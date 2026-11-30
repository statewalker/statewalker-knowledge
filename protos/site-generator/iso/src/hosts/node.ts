#!/usr/bin/env -S node --experimental-strip-types
/**
 * Node host of the isomorphic generator: wires NodeFilesApi instances, esbuild-wasm and a
 * webrun-vcs bare-clone store to the core. The core itself imports nothing from Node.
 *
 *   node --experimental-strip-types iso/src/hosts/node.ts build <git-url|folder> [--ref r] [--path p] [--out dir] [--preview]
 */
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import * as esbuild from "esbuild-wasm";
import { generate } from "../core/generate.ts";
import { openGitSource } from "../sources/git-source.ts";
import { PINS } from "./pins.ts";

const ISO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    ref: { type: "string" },
    path: { type: "string" },
    out: { type: "string", default: "dist-iso" },
    preview: { type: "boolean", default: false },
  },
});
const [command, repo] = positionals;
if (!["build", "check"].includes(command) || !repo) {
  console.error(
    "usage: node.ts build|check <git-url|folder> [--ref r] [--path p] [--out dir] [--preview]",
  );
  process.exit(2);
}
const t0 = Date.now();
const nodeFiles = (dir: string) => {
  mkdirSync(dir, { recursive: true });
  return new NodeFilesApi({ rootDir: dir });
};
let source: FilesApi;
let commit: string | undefined;
if (/^https?:\/\//.test(repo)) {
  const store = nodeFiles(join(ISO, ".cache/repos", encodeURIComponent(repo)));
  const s = await openGitSource({ url: repo, ref: values.ref, path: values.path, store });
  source = s.files;
  commit = s.commit;
  console.log(
    `source: ${repo}@${values.ref ?? "main"} ${commit.slice(0, 7)} (webrun-vcs bare clone, ${Date.now() - t0} ms)`,
  );
} else {
  const root = nodeFiles(resolve(repo));
  source = values.path ? new CompositeFilesApi(root, `/${values.path}`) : root;
}
const outDir = resolve(values.out as string);
rmSync(outDir, { recursive: true, force: true });
const { pages, problems, timings, packages } = await generate({
  source,
  out: nodeFiles(outDir),
  theme: nodeFiles(join(ISO, "theme")),
  cache: nodeFiles(join(ISO, ".cache/packages")),
  pins: PINS,
  esbuild,
  preview: values.preview,
  checkOnly: command === "check",
  repo,
  commit,
});
for (const p of problems) console.error(`✗ ${p.page}: ${p.message}`);
const cells = pages.reduce((n, p) => n + p.cells.length, 0);
console.log(
  `${problems.length ? "✗" : "✓"} ${command}: ${pages.length} pages, ${cells} live cells, ${problems.length} problems, ` +
    `packages ${packages.fetched} fetched / ${packages.cached} cached, ${((Date.now() - t0) / 1000).toFixed(1)} s ` +
    `${JSON.stringify(timings)}${command === "build" && !problems.length ? ` → ${values.out}` : ""}`,
);
process.exit(problems.length ? 1 : 0);
