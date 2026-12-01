#!/usr/bin/env -S node --experimental-strip-types --no-warnings
/**
 * Node host of the site generator: wires NodeFilesApi instances, esbuild-wasm and the theme
 * package to the core, which itself imports nothing from Node.
 *
 *   site-generator build [project-dir] [--out dist] [--cache dir] [--preview] [--source name=dir]...
 *   site-generator check [project-dir] [--source name=dir]...
 *   site-generator init [project-dir] [--title name]
 *
 * `--preview` marks the build `noindex` (meta, `X-Robots-Tag`, `Disallow: /`) and drops statistics.
 * `project-dir` (default: the current directory) holds `site/`. `--source name=dir` mounts a
 * read-only source under `sources/<name>/` for the checks (`root=../statewalker-root` gives the
 * statewalker preset the root glossary). The static checks of `@statewalker/site-checks`, with the
 * rules of the site's preset, run first. `check` (check mode) also type-checks the live cells
 * against the project's workspace packages (`@statewalker/notebook-typecheck`) and builds nothing.
 * `init` writes a minimal `site/` (config naming the statewalker preset, one page per required
 * section) that passes `check`; it refuses a project that already has `site/`. Its title defaults
 * to the project folder's name.
 * Exits 1 when the checks or the build report problems, 2 on a usage error.
 */
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { typecheckProject } from "@statewalker/notebook-typecheck";
import { runTypedoc } from "@statewalker/site-api-reference/typedoc";
import { checkSource, type SitePreset } from "@statewalker/site-checks";
import { checkProject } from "@statewalker/site-checks/node";
import { statewalkerPreset } from "@statewalker/site-preset";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import * as esbuild from "esbuild-wasm";
import { generate } from "../core/generate.ts";
import { initSite } from "../core/init.ts";
import { outDirRefusal } from "./out-dir.ts";

const USAGE =
  "usage: site-generator build [project-dir] [--out dir] [--cache dir] [--preview] [--source name=dir]... | " +
  "site-generator check [project-dir] [--source name=dir]... | " +
  "site-generator init [project-dir] [--title name]";
const require = createRequire(import.meta.url);

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", default: "dist" },
    cache: { type: "string" },
    preview: { type: "boolean", default: false },
    source: { type: "string", multiple: true },
    title: { type: "string" },
  },
});
const [command, projectArg = "."] = positionals;
if (!["build", "check", "init"].includes(command ?? "") || positionals.length > 2) {
  console.error(USAGE);
  process.exit(2);
}

if (command === "init") {
  const project = resolve(projectArg);
  mkdirSync(project, { recursive: true });
  const { written, refusal } = await initSite(new NodeFilesApi({ rootDir: project }), {
    title: (values.title as string | undefined) ?? basename(project),
  });
  if (refusal) {
    console.error(`site-generator: ${refusal}`);
    process.exit(2);
  }
  for (const path of written) console.log(`  ${path}`);
  console.log(`✓ init: ${written.length} files → ${join(project, "site")}`);
  process.exit(0);
}

// The project as the checks see it: its folder, with each source mounted under sources/<name>/.
const sources: Record<string, string> = {};
for (const arg of (values.source as string[] | undefined) ?? []) {
  const at = arg.indexOf("=");
  if (at <= 0 || at === arg.length - 1) {
    console.error(`site-generator: --source takes name=dir, got ${arg}`);
    process.exit(2);
  }
  sources[arg.slice(0, at)] = resolve(arg.slice(at + 1));
}
const withSources = (project: FilesApi): FilesApi => {
  if (!Object.keys(sources).length) return project;
  let files = new CompositeFilesApi(project);
  for (const [name, dir] of Object.entries(sources))
    files = files.mount(`/sources/${name}`, new NodeFilesApi({ rootDir: dir }));
  return files;
};
const presets: Record<string, SitePreset> = { [statewalkerPreset.name]: statewalkerPreset };
const themeDir = dirname(require.resolve("@statewalker/site-theme/package.json"));

if (command === "check") {
  const project = resolve(projectArg);
  const t0 = Date.now();
  const { problems, pages } = await checkProject(project, {
    files: withSources(new NodeFilesApi({ rootDir: project })),
    presets,
    typecheck: async ({ project, config }) =>
      typecheckProject({
        project,
        config: config as { packages?: Record<string, string> },
        paths: { "@statewalker/site-theme/*": [join(themeDir, "src/*")] },
      }),
  });
  for (const p of problems) console.error(`✗ ${p.page}: ${p.message}`);
  console.log(
    `${problems.length ? "✗" : "✓"} check: ${pages} pages, ${problems.length} problems, ` +
      `${((Date.now() - t0) / 1000).toFixed(1)} s`,
  );
  process.exit(problems.length ? 1 : 0);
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
  // The sources (`--source name=dir`) are mounted under `sources/<name>/`, so the preset reads the
  // root glossary there both in the checks and in the build.
  source: withSources(new NodeFilesApi({ rootDir: resolve(projectArg) })),
  out: folder(outDir),
  presets,
  theme: new NodeFilesApi({ rootDir: themeDir }),
  cache: folder(
    resolve(values.cache ?? join(homedir(), ".cache/statewalker-site-generator/packages")),
  ),
  esbuild,
  preview: values.preview as boolean,
  check: ({ files, config }) => {
    const preset = config.preset === undefined ? undefined : presets[config.preset];
    if (config.preset !== undefined && !preset)
      return [{ page: "site/site.config.ts", message: `preset not found: ${config.preset}` }];
    return checkSource({ files, config, rules: preset?.rules });
  },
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
