#!/usr/bin/env -S node --experimental-strip-types --no-warnings
/**
 * Node host of the site generator: wires NodeFilesApi instances, esbuild-wasm and the theme
 * package to the core, which itself imports nothing from Node.
 *
 *   site-generator build [project-dir] [--out dist] [--cache dir] [--preview] [--source name=dir]...
 *   site-generator fetch <sites.json> [--site name] [--repos dir]
 *   site-generator build-all <sites.json> [--out dist] [--cache dir] [--repos dir] [--preview]
 *   site-generator build <sites.json> --site <name> [--out dist] [--cache dir] [--repos dir] [--preview]
 *   site-generator build-all <sites.json> ... --demos <demos-out>
 *   site-generator demos <sites.json> [--site name] [--out demos-out] [--work dir] [--repos dir] [--force]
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
 * `demos` runs the demos each site's `site.config.ts` declares (`@statewalker/site-generator-demos`).
 * Like `build-all`, it reads the clones `fetch` made (no git request, no `tokenEnv` variable read)
 * and opens every site before running any site's code; each project is then checked out from
 * its clone (or local folder) under `--work` (default `~/.cache/statewalker-site-generator/demos`),
 * each demo installed, built and tested in a clean environment (no variable of this process but
 * `PATH`: no token, no publishing key), and published to `<out>/<domain>/` only when its test
 * passes; a failing demo keeps its last passing folder. `<out>/_status/<site>.json` records each
 * verdict; a demo whose paths did not change since its last run is skipped unless `--force` (the
 * weekly and on-demand runs). A demo's domain must be listed in its site's `demos` in
 * `sites.json`. `build-all --demos <out>` reads those status files: each site's `demos/` page
 * lists its demos with a published build (a failing one marked). `demos` exits 1 when a demo fails.
 * Exits 1 when the checks or the build report problems, 2 on a usage error.
 */
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { typecheckProject } from "@statewalker/notebook-typecheck";
import { runTypedoc } from "@statewalker/site-api-reference/typedoc";
import { checkSource, type SitePreset } from "@statewalker/site-checks";
import { checkProject } from "@statewalker/site-checks/node";
import {
  type ListedDemo,
  listedDemos,
  parseDemoStatus,
  runDemos,
  statusPath,
} from "@statewalker/site-generator-demos";
import { statewalkerPreset } from "@statewalker/site-preset";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import * as esbuild from "esbuild-wasm";
import type { TypedocRunner } from "../core/api.ts";
import { generate, loadSiteConfig, SiteConfigError } from "../core/generate.ts";
import { initSite } from "../core/init.ts";
import { GitCloneMissingError } from "../sources/git-source.ts";
import { isGitUrl, type SiteEntry } from "../sources/registry.ts";
import { fetchSite, type OpenedSite, openSite, type SourceHost } from "../sources/site-source.ts";
import { checkoutTypedoc } from "./checkout-typedoc.ts";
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
  "site-generator build-all <sites.json> [--out dir] [--cache dir] [--repos dir] [--preview] [--demos dir] | " +
  "site-generator build <sites.json> --site <name> [--out dir] [--cache dir] [--repos dir] [--preview] [--demos dir] | " +
  "site-generator demos <sites.json> [--site name] [--out dir] [--work dir] [--repos dir] [--cache dir] [--force] | " +
  "site-generator check [project-dir] [--source name=dir]... | " +
  "site-generator init [project-dir] [--title name]";
const require = createRequire(import.meta.url);

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    cache: { type: "string" },
    preview: { type: "boolean", default: false },
    source: { type: "string", multiple: true },
    title: { type: "string" },
    site: { type: "string" },
    repos: { type: "string" },
    demos: { type: "string" },
    work: { type: "string" },
    force: { type: "boolean", default: false },
  },
});
const [command, projectArg = "."] = positionals;
if (
  !["build", "build-all", "fetch", "check", "init", "demos"].includes(command ?? "") ||
  positionals.length > 2 ||
  ((command === "build-all" || command === "fetch" || command === "demos") &&
    positionals.length !== 2) ||
  (values.site !== undefined &&
    command !== "build" &&
    command !== "fetch" &&
    command !== "demos") ||
  ((values.work !== undefined || values.force) && command !== "demos") ||
  (values.demos !== undefined &&
    command !== "build-all" &&
    !(command === "build" && values.site !== undefined))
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
  /** The project on disk, for TypeDoc; a git source has none and passes `typedoc`. */
  projectDir?: string;
  /** TypeDoc over a project with no folder on disk (`checkoutTypedoc`). */
  typedoc?: TypedocRunner;
  repo?: string;
  commit?: string;
  analytics?: SiteConfigAnalytics;
  demos?: ListedDemo[];
  privacy?: string;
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
    demos: o.demos,
    privacy: o.privacy,
    check: ({ files, config }) => {
      const preset = config.preset === undefined ? undefined : presets[config.preset];
      if (config.preset !== undefined && !preset)
        return [{ page: "site/site.config.ts", message: `preset not found: ${config.preset}` }];
      return checkSource({ files, config, rules: preset?.rules });
    },
    typedoc: projectDir === undefined ? o.typedoc : (dir) => runTypedoc(resolve(projectDir, dir)),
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

/** The listed demos of a site, from the status file under `--demos` (none without one). */
function siteDemos(site: string): ListedDemo[] | undefined {
  if (values.demos === undefined) return undefined;
  const file = join(resolve(values.demos), statusPath(site));
  return listedDemos(parseDemoStatus(existsSync(file) ? readFileSync(file, "utf8") : undefined));
}

/** A registry entry and what `openSite` read of it. */
type OpenedEntry = { site: SiteEntry; opened: OpenedSite };

/**
 * Opens every site (no network, no token: git entries from the clones `fetch` made) before the
 * caller runs any site's code; prints and counts the ones that cannot be opened.
 */
async function openSites(
  sites: SiteEntry[],
  host: SourceHost,
): Promise<{ opened: OpenedEntry[]; ok: boolean }> {
  let ok = true;
  const opened: OpenedEntry[] = [];
  for (const site of sites) {
    try {
      opened.push({ site, opened: await openSite(site, host) });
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
  return { opened, ok };
}

/** Runs the demos of each opened site; false when a demo failed. */
async function runSiteDemos(
  opened: OpenedEntry[],
  outDir: string,
  workDir: string,
): Promise<boolean> {
  let ok = true;
  for (const { site, opened: openedSite } of opened) {
    try {
      const config = await loadSiteConfig({
        source: openedSite.files,
        theme: new NodeFilesApi({ rootDir: themeDir }),
        cache: folder(cacheDir),
        esbuild,
      });
      const { results } = await runDemos({
        site: site.name,
        // Checked out to disk from what `openSite` read: the clone, or the local folder.
        project: openedSite.project.files,
        commit: openedSite.project.commit,
        demos: config.demos,
        allowedDomains: site.demos ?? [],
        outDir,
        workDir,
        force: values.force as boolean,
        log: (message) => console.log(`  ${site.name}/${message}`),
      });
      for (const r of results) {
        if (r.outcome === "failed") {
          ok = false;
          console.error(
            `✗ ${site.name}/${r.name}: ${r.error}${r.logFile ? ` (log: ${r.logFile})` : ""}`,
          );
        } else if (r.outcome === "skipped") {
          console.log(`- ${site.name}/${r.name}: skipped (no change since its last run)`);
        } else {
          console.log(`✓ ${site.name}/${r.name}: published → ${join(outDir, r.domain)}`);
        }
      }
      if (!results.length) console.log(`- ${site.name}: no demos`);
    } catch (error) {
      // A config esbuild cannot bundle: one line per problem, as `build` reports them.
      const lines =
        error instanceof SiteConfigError
          ? error.problems.map((p) => `${p.page}: ${p.message}`)
          : [(error as Error).message];
      for (const line of lines) console.error(`✗ ${site.name}: ${line}`);
      ok = false;
    }
  }
  return ok;
}

if (command === "build-all" || command === "demos" || values.site !== undefined) {
  const { loaded, sites } = await selectedSites();
  const { registry, base } = loaded;
  // A token in this process's environment is readable by the site code it runs, whatever is done
  // to it here: only `fetch` should get one.
  for (const name of tokenVariables(sites)) {
    if (process.env[name] !== undefined)
      console.error(
        `site-generator: warning: ${name} is set in this ${command}'s environment, where site ` +
          "code can read it; set it only for `site-generator fetch`, in a separate job",
      );
  }
  // The output folders are emptied: none may hold a local repository, the registry's folder,
  // the bare clones or the current directory, and an existing one must hold an earlier build.
  const outBase = resolve(values.out ?? (command === "demos" ? "demos-dist" : "dist"));
  const kept = [...new Set([...localRepositories(loaded), base, reposDir, cacheDir])];
  // No tokens, no network: git entries are read from the clones `fetch` made.
  const host = nodeSourceHost({ base, reposDir });
  if (command === "demos") {
    // Demo folders under --out are replaced and checkouts under --work emptied.
    const workDir = resolve(
      values.work ?? join(homedir(), ".cache/statewalker-site-generator/demos"),
    );
    for (const dir of kept) {
      for (const target of [outBase, workDir]) {
        const refusal = outDirRefusal(target, dir, process.cwd());
        if (refusal) {
          console.error(`site-generator: ${refusal}`);
          process.exit(2);
        }
      }
    }
    // Every site is opened before any site's code (its config, its demos) runs.
    const { opened, ok } = await openSites(sites, host);
    const demosOk = await runSiteDemos(opened, outBase, workDir);
    process.exit(ok && demosOk ? 0 : 1);
  }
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
  // Every site is opened before any is built: building runs the site's own code in this process.
  const { opened, ok: openedOk } = await openSites(sites, host);
  let ok = openedOk;
  for (const { site, opened: openedSite } of opened) {
    const files = openedSite.files;
    const commit = openedSite.project.commit;
    const outDir = join(outBase, site.name);
    rmSync(outDir, { recursive: true, force: true });
    // A git site has no folder on disk: TypeDoc runs over its commit written to a temporary one.
    const checkout = isGitUrl(site.repo)
      ? checkoutTypedoc({
          repository: openedSite.project.repository,
          path: openedSite.project.path,
          // Nothing is installed: an npm import stays unresolved, with a warning, not a failure.
          run: (dir, warn) => runTypedoc(dir, { unresolvedImport: warn }),
          warn: (dir, message) =>
            console.error(
              `⚠ ${site.name}: ${dir}: api: ${message}, its types are shown unresolved`,
            ),
        })
      : undefined;
    try {
      const statistics = registry.defaults.statistics;
      ok =
        (await buildSite({
          label: `${site.name}: `,
          source: files,
          outDir,
          projectDir: checkout ? undefined : resolve(base, site.repo, site.path ?? "."),
          typedoc: checkout?.typedoc,
          repo: site.repo,
          commit,
          demos: siteDemos(site.name),
          analytics:
            statistics && site.statistics
              ? { provider: "umami", src: statistics.src, websiteId: site.statistics }
              : undefined,
          privacy: registry.defaults.privacy,
        })) && ok;
    } catch (error) {
      console.error(`✗ ${site.name}: ${(error as Error).message}`);
      ok = false;
    } finally {
      checkout?.dispose();
    }
  }
  process.exit(ok ? 0 : 1);
}

const outDir = resolve(values.out ?? "dist");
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
