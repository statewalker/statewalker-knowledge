#!/usr/bin/env -S node --experimental-strip-types --no-warnings
/**
 * Node host of the site generator: wires NodeFilesApi instances, esbuild-wasm and the theme
 * package to the core, which itself imports nothing from Node.
 *
 *   site-generator build [project-dir] [--out dist] [--cache dir] [--preview] [--source name=dir]...
 *   site-generator fetch <sites.json> [--site name] [--repos dir]
 *   site-generator build-all <sites.json> [--out dist] [--cache dir] [--repos dir] [--preview]
 *   site-generator build <sites.json> --site <name> [--out dist] [--cache dir] [--repos dir] [--preview]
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
 * `build-all` builds every site of a registry (`sites.json`, a path or an https URL; see
 * `src/sources/registry.ts`) into `<out>/<name>/`, and `build <sites.json> --site <name>` one of
 * them. A local path (relative to the registry's folder) is read as it is. A git site, and a git
 * source, is read from a webrun-vcs bare clone kept under `--repos` (default
 * `~/.cache/statewalker-site-generator/repos`), which `fetch` creates and updates (depth 1,
 * incrementally): `build-all` and `build --site` make no git request and never read a `tokenEnv`
 * variable; a git entry whose clone lacks its ref is a problem telling to run `fetch` first. A
 * site's `sources` are mounted read-only under `sources/<name>/`.
 * `fetch` (optionally `--site name`) is the only command that reads the tokens: the variable a
 * private remote's `tokenEnv` names, sent to that remote's git requests only. It imports no site
 * code. Site code (config, data loaders) runs in the build's process as the same user, and on
 * Linux a process can read the environment of any other process of its user (`/proc/<pid>/
 * environ`, its parent's too, even after a variable is deleted), so the token must never be in a
 * process that builds, nor in its parents: run `fetch` in a separate CI job (whose runner runs
 * no site code) and hand the clones to the build job. A build that finds a `tokenEnv` variable
 * set in its own environment warns.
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
import { GitCloneMissingError } from "../sources/git-source.ts";
import { isGitUrl, type SiteEntry } from "../sources/registry.ts";
import { fetchSite, openSite } from "../sources/site-source.ts";
import {
  type LoadedRegistry,
  loadRegistry,
  localRepositories,
  nodeSourceHost,
  readTokens,
  tokenVariables,
} from "./node-sources.ts";
import { outDirRefusal, siteOutDirRefusal } from "./out-dir.ts";

const USAGE =
  "usage: site-generator build [project-dir] [--out dir] [--cache dir] [--preview] [--source name=dir]... | " +
  "site-generator fetch <sites.json> [--site name] [--repos dir] | " +
  "site-generator build-all <sites.json> [--out dir] [--cache dir] [--repos dir] [--preview] | " +
  "site-generator build <sites.json> --site <name> [--out dir] [--cache dir] [--repos dir] [--preview] | " +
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
    site: { type: "string" },
    repos: { type: "string" },
  },
});
const [command, projectArg = "."] = positionals;
if (
  !["build", "build-all", "fetch", "check", "init"].includes(command ?? "") ||
  positionals.length > 2 ||
  ((command === "build-all" || command === "fetch") && positionals.length !== 2) ||
  (values.site !== undefined && command !== "build" && command !== "fetch")
) {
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

/** The registry and the sites selected by `--site` (all without it); exits 2 on an error. */
async function selectedSites(): Promise<{ loaded: LoadedRegistry; sites: SiteEntry[] }> {
  let loaded: LoadedRegistry;
  try {
    loaded = await loadRegistry(projectArg);
  } catch (error) {
    console.error(`site-generator: ${(error as Error).message}`);
    process.exit(2);
  }
  let sites: SiteEntry[] = loaded.registry.sites;
  if (values.site !== undefined) {
    sites = sites.filter((s) => s.name === values.site);
    if (!sites.length) {
      console.error(`site-generator: ${projectArg} has no site named ${values.site}`);
      process.exit(2);
    }
  }
  return { loaded, sites };
}
const reposDir = resolve(
  values.repos ?? join(homedir(), ".cache/statewalker-site-generator/repos"),
);

if (command === "fetch") {
  // The only command that reads tokens; it runs no site code.
  const { loaded, sites } = await selectedSites();
  const host = nodeSourceHost({
    base: loaded.base,
    reposDir,
    tokens: readTokens(sites, process.env),
    log: (message) => console.log(`  ${message}`),
  });
  let ok = true;
  for (const site of sites) {
    try {
      await fetchSite(site, host);
    } catch (error) {
      console.error(`✗ ${site.name}: ${(error as Error).message}`);
      ok = false;
    }
  }
  process.exit(ok ? 0 : 1);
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
const cacheDir = resolve(
  values.cache ?? join(homedir(), ".cache/statewalker-site-generator/packages"),
);

/** Builds one site into `outDir` (already emptied) and prints its problems and summary. */
async function buildSite(o: {
  label: string;
  source: FilesApi;
  outDir: string;
  /** The project on disk, for TypeDoc; a git source has none. */
  projectDir?: string;
  repo?: string;
  commit?: string;
  analytics?: SiteConfigAnalytics;
}): Promise<boolean> {
  const t0 = Date.now();
  const projectDir = o.projectDir;
  const { pages, problems } = await generate({
    // The sources are mounted under `sources/<name>/`, so the preset reads the root glossary
    // there both in the checks and in the build.
    source: o.source,
    out: folder(o.outDir),
    presets,
    theme: new NodeFilesApi({ rootDir: themeDir }),
    cache: folder(cacheDir),
    esbuild,
    preview: values.preview as boolean,
    repo: o.repo,
    commit: o.commit,
    analytics: o.analytics,
    check: ({ files, config }) => {
      const preset = config.preset === undefined ? undefined : presets[config.preset];
      if (config.preset !== undefined && !preset)
        return [{ page: "site/site.config.ts", message: `preset not found: ${config.preset}` }];
      return checkSource({ files, config, rules: preset?.rules });
    },
    typedoc: projectDir === undefined ? undefined : (dir) => runTypedoc(resolve(projectDir, dir)),
  });
  for (const p of problems) console.error(`✗ ${o.label}${p.page}: ${p.message}`);
  const cells = pages.reduce((n, p) => n + p.cells.length, 0);
  console.log(
    `${problems.length ? "✗" : "✓"} ${o.label || "build: "}${pages.length} pages, ${cells} live cells, ` +
      `${problems.length} problems, ${((Date.now() - t0) / 1000).toFixed(1)} s` +
      (problems.length ? "" : ` → ${o.outDir}`),
  );
  return problems.length === 0;
}

type SiteConfigAnalytics = Parameters<typeof generate>[0]["analytics"];

if (command === "build-all" || values.site !== undefined) {
  const { loaded, sites } = await selectedSites();
  const { registry, base } = loaded;
  // A token in this process's environment is readable by the site code it runs, whatever is done
  // to it here: only `fetch` should get one.
  for (const name of tokenVariables(sites)) {
    if (process.env[name] !== undefined)
      console.error(
        `site-generator: warning: ${name} is set in this build's environment, where site code can ` +
          "read it; set it only for `site-generator fetch`, in a separate job",
      );
  }
  // The output folders are emptied: none may hold a local repository, the registry's folder,
  // the bare clones or the current directory, and an existing one must hold an earlier build.
  const outBase = resolve(values.out as string);
  const kept = [...new Set([...localRepositories(loaded), base, reposDir, cacheDir])];
  for (const site of sites) {
    const refusals = [
      ...kept.map((dir) => outDirRefusal(join(outBase, site.name), dir, process.cwd())),
      // Only a folder this generator built is emptied.
      siteOutDirRefusal(join(outBase, site.name)),
    ];
    const refusal = refusals.find((r) => r !== undefined);
    if (refusal) {
      console.error(`site-generator: ${refusal}`);
      process.exit(2);
    }
  }
  // No tokens, no network: git entries are read from the clones `fetch` made.
  const host = nodeSourceHost({ base, reposDir });
  let ok = true;
  // Every site is opened before any is built: building runs the site's own code in this process.
  const opened: { site: SiteEntry; files: FilesApi; commit?: string }[] = [];
  for (const site of sites) {
    try {
      const { files, project } = await openSite(site, host);
      opened.push({ site, files, commit: project.commit });
    } catch (error) {
      let message = (error as Error).message;
      if (error instanceof GitCloneMissingError)
        message +=
          ` under ${reposDir}: run \`site-generator fetch ${projectArg}\` first (same --repos), ` +
          "in a CI job or step of its own: its token goes to fetch only, never to a build";
      console.error(`✗ ${site.name}: ${message}`);
      ok = false;
    }
  }
  for (const { site, files, commit } of opened) {
    const outDir = join(outBase, site.name);
    rmSync(outDir, { recursive: true, force: true });
    try {
      const statistics = registry.defaults.statistics;
      ok =
        (await buildSite({
          label: `${site.name}: `,
          source: files,
          outDir,
          projectDir: isGitUrl(site.repo) ? undefined : resolve(base, site.repo, site.path ?? "."),
          repo: site.repo,
          commit,
          analytics:
            statistics && site.statistics
              ? { provider: "umami", src: statistics.src, websiteId: site.statistics }
              : undefined,
        })) && ok;
    } catch (error) {
      console.error(`✗ ${site.name}: ${(error as Error).message}`);
      ok = false;
    }
  }
  process.exit(ok ? 0 : 1);
}

const outDir = resolve(values.out as string);
const refusal = outDirRefusal(outDir, resolve(projectArg), process.cwd());
if (refusal) {
  console.error(`site-generator: ${refusal}`);
  process.exit(2);
}
rmSync(outDir, { recursive: true, force: true });
const ok = await buildSite({
  label: "",
  source: withSources(new NodeFilesApi({ rootDir: resolve(projectArg) })),
  outDir,
  projectDir: resolve(projectArg),
});
process.exit(ok ? 0 : 1);
