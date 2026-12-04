// The isomorphic site generator: a project FilesApi in, a site FilesApi out. No `node:*` imports;
// the hosts (../hosts/) supply esbuild, the FilesApi instances and fetch.
import type { Esbuild } from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import type { SiteConfig } from "../config.ts";
import { collectApiPages, type TypedocRunner } from "./api.ts";
import { createBundler, createWorkspace } from "./bundler.ts";
import {
  importCode,
  listFiles,
  readBytes,
  readText,
  tryReadText,
  writeBytes,
  writeText,
} from "./fs.ts";
import { type MediaCopies, resolveRelativeLinks } from "./links.ts";
import {
  contentSecurityPolicy,
  cspHash,
  headersFile,
  inlineScripts,
  pageHref,
  robotsTxt,
  sitemapXml,
  tagHref,
  tagIndex,
} from "./outputs.ts";
import { type PinConflict, pinnedPackages } from "./packages.ts";
import { buildNav, checkTags, collectPages, type PageModel, type Problem } from "./pages.ts";
import { PINS } from "./pins.ts";
import { buildCss } from "./styles.ts";

export interface GenerateOptions {
  /** The project: the folder that holds `site/`, as a FilesApi (a commit, a folder, memory). */
  source: FilesApi;
  /** Where the site is written. */
  out: FilesApi;
  /** The theme package's files (`@statewalker/site-theme`): its sources are under `/src`. */
  theme: FilesApi;
  /** The package store: npm packages downloaded once and kept here. */
  cache: FilesApi;
  esbuild: Esbuild;
  /** Versions every page gets (React, notebook-kit, Tailwind…). Default: {@link PINS}. */
  pins?: Record<string, string>;
  fetch?: typeof fetch;
  /** A preview build: marked `noindex` (meta, `X-Robots-Tag`, `Disallow: /`), no statistics. */
  preview?: boolean;
  /** The repository built from, as `build.json` records it. */
  repo?: string;
  /** The commit built from, as `build.json` records it. */
  commit?: string;
  /**
   * Statistics for this build, in place of the config's `analytics` (the central build's
   * registry gives each site its website id).
   */
  analytics?: SiteConfig["analytics"];
  /** The privacy page every footer links, in place of the config's `privacy`. */
  privacy?: string;
  log?: (msg: string) => void;
  /**
   * Static checks run on the project once its config is loaded, before anything is built; the
   * problems they report stop the build. The Node host passes `@statewalker/site-checks`'
   * `checkSource`.
   */
  check?: (input: { files: FilesApi; config: SiteConfig }) => Promise<Problem[]> | Problem[];
  /** Runs TypeDoc for the config's `api` packages (a Node host passes `runTypedoc`). */
  typedoc?: TypedocRunner;
  /**
   * The presets a config may name (`preset`), by name: a named preset that is not here is a
   * problem. Without this map the config's preset is left to the checks (`check`) and the build
   * applies none. The hosts are to pass `@statewalker/site-preset`.
   */
  presets?: Record<string, BuildPreset>;
  /**
   * The demos the site's `demos/` page lists: the passing ones of the demos runner's status file
   * (`@statewalker/site-generator-demos`' `listedDemos`). The page is written when this is given
   * or the config declares demos; without it, it lists none.
   */
  demos?: ListedDemo[];
}

/** A demo as the site's demos index lists it. */
export interface ListedDemo {
  /** Its latest run failed: the domain still serves its last passing build. */
  failing?: boolean;
  name: string;
  title: string;
  description?: string;
  url: string;
}

/** A page as a preset's page transform sees it. */
export interface PresetPage {
  slug: string;
  /** Project-relative source file: `site/pages/guide.md`, `GLOSSARY.md`. */
  source: string;
}

/**
 * What the generator applies from the preset a site names (`@statewalker/site-checks`' presets
 * carry these beside their rules).
 */
export interface BuildPreset {
  name: string;
  /** A token stylesheet (CSS text): loaded after the theme, before the site's `themeOverride`. */
  tokensCss?: string;
  /**
   * Called once per build, after the pages are collected, with the project's files (sources
   * mounted under `sources/<name>/`); the transform it returns rewrites each page's HTML (not the
   * API reference's).
   */
  pageHtml?(ctx: {
    read(path: string): Promise<string | undefined>;
  }): Promise<((html: string, page: PresetPage) => string) | undefined>;
}

export interface GenerateResult {
  pages: PageModel[];
  problems: Problem[];
  timings: Record<string, number>;
  packages: { cached: number; fetched: number };
}

/** FNV-1a: a short content hash for asset names. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function isHttpUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

const SITE_GENERATOR_MODULE = "export const defineSite = (config) => config;\n";

/**
 * The config could not be bundled: its problems, as `generate()` reports them
 * (`site/site.config.ts: cannot resolve import "<spec>"`), one per line in the message.
 */
export class SiteConfigError extends Error {
  readonly problems: Problem[];
  constructor(problems: Problem[]) {
    super(problems.map((p) => `${p.page}: ${p.message}`).join("\n"));
    this.name = "SiteConfigError";
    this.problems = problems;
  }
}

/**
 * Loads a project's `site/site.config.ts` alone (bundled and imported as the build does), for
 * hosts that need the config without a build: the demos runner reads its `demos`. Throws
 * `SiteConfigError` when esbuild cannot bundle it (an import it cannot resolve).
 */
export async function loadSiteConfig(o: {
  source: FilesApi;
  theme: FilesApi;
  cache: FilesApi;
  esbuild: Esbuild;
  pins?: Record<string, string>;
  fetch?: typeof fetch;
}): Promise<SiteConfig> {
  const pins = o.pins ?? PINS;
  const store = pinnedPackages({
    cache: o.cache,
    pins,
    fetch: o.fetch,
    stats: { cached: 0, fetched: 0 },
  });
  const ws = await createWorkspace({
    project: o.source,
    theme: o.theme,
    pins,
    aliases: { "@statewalker/site-generator": "/entries/site-generator.js" },
  });
  const bundler = createBundler(o.esbuild, ws, store);
  await bundler.entry("site-generator.js", SITE_GENERATOR_MODULE);
  let code: string;
  try {
    code = await bundler.bundle("/project/site/site.config.ts", { platform: "neutral" });
  } catch (e) {
    const found = bundleProblems(e, projectFile);
    if (!found) throw e;
    throw new SiteConfigError(found);
  }
  return (await importCode<{ default: SiteConfig }>(code)).default;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The demos index's HTML: one link per listed demo, a failing one marked. */
function demosHtml(title: string, demos: ListedDemo[]): string {
  if (!demos.length)
    return `<h1>Demos</h1>\n<p>No demo of ${escapeHtml(title)} is available right now.</p>\n`;
  const items = demos.map(
    (d) =>
      `<li${d.failing ? ' class="demo-failing"' : ""}><a href="${escapeHtml(d.url)}" data-demo="${escapeHtml(d.name)}">${escapeHtml(d.title)}</a>` +
      (d.description ? ` — ${escapeHtml(d.description)}` : "") +
      (d.failing
        ? " <small>(its latest version fails its tests; this is the last passing one)</small>"
        : "") +
      "</li>",
  );
  return `<h1>Demos</h1>\n<ul class="demos">\n${items.join("\n")}\n</ul>\n`;
}

export async function generate(o: GenerateOptions): Promise<GenerateResult> {
  const log = o.log ?? (() => {});
  const pins = o.pins ?? PINS;
  const timings: Record<string, number> = {};
  let t = Date.now();
  const lap = (name: string) => {
    const now = Date.now();
    timings[name] = now - t;
    t = now;
    log(`${name}: ${timings[name]} ms`);
  };
  const stats = { cached: 0, fetched: 0 };
  const store = pinnedPackages({ cache: o.cache, pins, fetch: o.fetch, stats });
  const ws = await createWorkspace({
    project: o.source,
    theme: o.theme,
    pins,
    aliases: { "@statewalker/site-generator": "/entries/site-generator.js" },
  });
  const bundler = createBundler(o.esbuild, ws, store);
  await bundler.entry("site-generator.js", SITE_GENERATOR_MODULE);

  // 1. The config: TypeScript, bundled and imported from source text like any module.
  const problems: Problem[] = [];
  let configCode: string;
  try {
    configCode = await bundler.bundle("/project/site/site.config.ts", { platform: "neutral" });
  } catch (e) {
    const found = bundleProblems(e, projectFile);
    if (!found) throw e;
    return { pages: [], problems: found, timings, packages: stats };
  }
  const config = (await importCode<{ default: SiteConfig }>(configCode)).default;
  if (o.check) {
    problems.push(...(await o.check({ files: o.source, config })));
    lap("checks");
    if (problems.length) return { pages: [], problems, timings, packages: stats };
  }
  let preset: BuildPreset | undefined;
  if (config.preset !== undefined && o.presets) {
    preset = o.presets[config.preset];
    if (!preset) {
      problems.push({ page: "site.config.ts", message: `preset not found: ${config.preset}` });
      return { pages: [], problems, timings, packages: stats };
    }
  }
  ws.aliases["@site"] = "/project/site";
  ws.aliases["@statewalker/site-theme"] = "/theme/src";
  // Workspace packages: cells and site components import the project's source, not npm.
  for (const [name, entry] of Object.entries(config.packages ?? {})) {
    if (!(await o.source.exists(`/${entry}`)))
      problems.push({ page: "site.config.ts", message: `package ${name}: ${entry} not found` });
    ws.aliases[name] = `/project/${entry}`;
  }
  if (o.analytics) config.analytics = o.analytics;
  if (o.privacy) config.privacy = o.privacy;
  // Visitors are told what is measured: a build with statistics links a privacy page.
  if (config.analytics && !o.preview && !config.privacy) {
    problems.push({
      page: "site.config.ts",
      message: "analytics needs a privacy page: set privacy",
    });
  }
  // The statistics script: its origin goes into the CSP, so it must be an absolute http(s) URL.
  if (config.analytics && !isHttpUrl(config.analytics.src)) {
    problems.push({
      page: "site.config.ts",
      message: `analytics.src must be an absolute http(s) URL: ${config.analytics.src}`,
    });
  }
  lap("config");

  // 2. Page models and navigation.
  const pages = await collectPages(o.source, config, problems);
  const media = await resolveRelativeLinks(pages, o.source, config, problems);
  const transform = await preset?.pageHtml?.({
    read: (path) => tryReadText(o.source, `/${path.replace(/^\/+/, "")}`),
  });
  if (transform) for (const p of pages) p.html = transform(p.html, p);
  const nav = buildNav(pages, config, problems);
  const api = await collectApiPages(config, o.typedoc, problems);
  pages.push(...api.pages);
  nav.push(...api.nav);
  checkTags(pages, config, problems);
  const demosIndex = o.demos !== undefined || !!config.demos?.length;
  if (demosIndex && pages.some((p) => p.slug === "demos")) {
    problems.push({
      page: "site/pages/demos.md",
      message: "the demos index is generated at demos/: this page would replace it",
    });
  }
  const ogImage = config.ogImage ? `/site/${config.ogImage}` : undefined;
  if (ogImage && !(await o.source.exists(ogImage))) {
    problems.push({
      page: "site.config.ts",
      message: `ogImage names no file: site/${config.ogImage}`,
    });
  }
  lap("pages");

  // Data: static files copied, loaders (`name.ext.ts`) run with the site's files and fetch only.
  if (!problems.length) await writeData(o, bundler, problems);
  if (!problems.length) await writeMedia(o, media);
  lap("data");
  if (problems.length) return { pages, problems, timings, packages: stats };

  // 3. The theme's server renderer: React components bundled once, rendered per page.
  const renderEntry = await bundler.entry(
    "render.tsx",
    [
      `import { createElement } from "react";`,
      `import { renderToString } from "react-dom/server";`,
      `import { Layout } from "@statewalker/site-theme/Layout";`,
      `import { TagIndex, TagPage } from "@statewalker/site-theme/tags";`,
      `const page = (props, children) => "<!doctype html>" + renderToString(createElement(Layout, props, children));`,
      `export const render = (props) => page(props);`,
      `export const renderTagIndex = (props, tags) => page(props, createElement(TagIndex, { tags }));`,
      `export const renderTagPage = (props, tag, pages) => page(props, createElement(TagPage, { tag, pages }));`,
    ].join("\n"),
  );
  type Tagged = { title: string; href: string; description?: string };
  let renderCode: string;
  try {
    renderCode = await bundler.bundle(renderEntry);
  } catch (e) {
    const found = bundleProblems(e, projectFile);
    if (!found) throw e;
    return { pages, problems: [...problems, ...found], timings, packages: stats };
  }
  const { render, renderTagIndex, renderTagPage } = await importCode<{
    render: (props: unknown) => string;
    renderTagIndex: (props: unknown, tags: { tag: string; pages: Tagged[] }[]) => string;
    renderTagPage: (props: unknown, tag: string, pages: Tagged[]) => string;
  }>(renderCode);
  lap("theme");

  // 4. The pages' scripts (a cell module per page with live cells, the tag filter), bundled in
  // one run: what two or more of them import (the notebook runtime, React…) is a shared chunk,
  // shipped once for the whole site. Entry files are named by page index (slugs `a/b` and `a-b`
  // would share a readable name); assets by readable name and content, made unique below.
  const entries: Record<string, string> = {};
  const names = new Map<string, string>(); // entry key -> readable asset name
  for (const [i, p] of pages.entries()) {
    if (!p.cellsModule) continue;
    entries[`page-${i}`] = await bundler.entry(`page-${i}.js`, p.cellsModule);
    names.set(`page-${i}`, p.slug.replace(/\//g, "-") || "index");
  }
  entries.filter = await bundler.entry(
    "tag-filter.js",
    `import "@statewalker/site-theme/client/tag-filter";`,
  );
  names.set("filter", "tag-filter");
  // The theme's script on every page: snippet copy buttons and the statistics events.
  entries.theme = await bundler.entry("theme.js", `import "@statewalker/site-theme/client/site";`);
  names.set("theme", "theme");
  const urls = new Map<string, string>(); // entry key -> URL
  let bundled: Awaited<ReturnType<typeof bundler.bundleEntries>> = [];
  try {
    bundled = await bundler.bundleEntries(entries, { minify: true });
  } catch (e) {
    const found = bundleProblems(e, (file) => pageOfEntry(file, pages));
    if (!found) throw e;
    problems.push(...found);
  }
  problems.push(...pinProblems(store.conflicts, pages));
  if (problems.length) return { pages, problems, timings, packages: stats };
  const assets = new Map<string, string>(); // asset name -> code
  for (const f of bundled) if (f.entry === undefined) assets.set(f.name, f.code);
  for (const f of bundled) {
    if (f.entry === undefined) {
      await writeText(o.out, `/_assets/${f.name}`, f.code);
      continue;
    }
    // Chunks are imported by their names, so an entry yields: `<name>-<hash>[-<n>].js`.
    const base = `${names.get(f.entry)}-${hash(f.code)}`;
    let name = `${base}.js`;
    for (let n = 2; assets.has(name) && assets.get(name) !== f.code; n++) name = `${base}-${n}.js`;
    assets.set(name, f.code);
    await writeText(o.out, `/_assets/${name}`, f.code);
    urls.set(f.entry, `/_assets/${name}`);
  }
  const scripts = new Map<string, string>();
  for (const [i, p] of pages.entries()) {
    const url = urls.get(`page-${i}`);
    if (url) scripts.set(p.slug, url);
  }
  const filterUrl = urls.get("filter");
  const themeUrl = urls.get("theme");
  lap("bundles");

  // 5. CSS: Tailwind compiled for the classes the theme, the site's components and the pages use.
  const sources = pages.map((p) => p.html + p.cellsModule);
  for (const rel of await listFiles(o.theme, "/src")) {
    if (/\.(tsx?|jsx?)$/.test(rel)) sources.push(await readText(o.theme, `/src/${rel}`));
  }
  for (const rel of await listFiles(o.source, "/site/components")) {
    if (/\.(tsx?|jsx?)$/.test(rel))
      sources.push(await readText(o.source, `/site/components/${rel}`));
  }
  const css = await buildCss({
    store,
    pins,
    themeCss: await readText(o.theme, "/src/theme.css"),
    presetCss: preset?.tokensCss,
    overrideCss: config.themeOverride
      ? await tryReadText(o.source, `/site/${config.themeOverride}`)
      : undefined,
    sources,
  });
  const cssUrl = `/_assets/site-${hash(css)}.css`;
  await writeText(o.out, cssUrl, css);
  lap("css");

  // 6. Pages: static HTML from the theme, then one page per tag and the tag index.
  const origin = config.url?.replace(/\/$/, "");
  let ogImageUrl: string | undefined;
  if (ogImage) {
    const name = `/social-card${ogImage.match(/\.[a-z0-9]+$/i)?.[0] ?? ""}`;
    await writeBytes(o.out, name, await readBytes(o.source, ogImage));
    ogImageUrl = origin ? origin + name : name;
  }
  const site = {
    title: config.title,
    description: config.description,
    url: config.url,
    lang: config.lang ?? "en",
    commit: o.commit,
    repo: o.repo ?? "",
    preview: !!o.preview,
    ogImage: ogImageUrl,
    privacy: config.privacy,
    // Statistics in normal builds only: a preview is never counted.
    statistics:
      config.analytics && !o.preview
        ? {
            src: config.analytics.src,
            websiteId: config.analytics.websiteId,
            domains: origin ? new URL(origin).hostname : undefined,
          }
        : undefined,
  };
  const written: { path: string; html: string }[] = [];
  const write = async (slug: string, html: string) => {
    written.push({ path: pageHref(slug), html });
    await writeText(o.out, slug ? `/${slug}/index.html` : "/index.html", html);
  };
  for (const p of pages) {
    const page = {
      title: p.title,
      description: p.description,
      tags: p.tags,
      slug: p.slug,
      source: p.source,
    };
    await write(
      p.slug,
      render({
        page,
        nav,
        site,
        html: p.html,
        assets: { css: cssUrl, site: themeUrl, script: scripts.get(p.slug) },
      }),
    );
  }
  const tags = tagIndex(pages).map(({ tag, pages }) => ({
    tag,
    pages: pages.map((p) => ({
      title: p.title,
      href: pageHref(p.slug),
      description: p.description,
    })),
  }));
  if (tags.length) {
    for (const { tag, pages: tagged } of tags) {
      const slug = tagHref(tag).slice(1, -1);
      const page = { title: `Tag: ${tag}`, description: `Pages tagged ${tag}.`, slug };
      const props = { page, nav, site, html: "", assets: { css: cssUrl, site: themeUrl } };
      await write(slug, renderTagPage(props, tag, tagged));
    }
    const page = { title: "Tags", description: `Every tag of ${config.title}.`, slug: "tags" };
    const props = {
      page,
      nav,
      site,
      html: "",
      assets: { css: cssUrl, site: themeUrl, script: filterUrl },
    };
    await write("tags", renderTagIndex(props, tags));
  }
  if (demosIndex) {
    const page = { title: "Demos", description: `The demos of ${config.title}.`, slug: "demos" };
    const html = demosHtml(config.title, o.demos ?? []);
    await write(
      "demos",
      render({ page, nav, site, html, assets: { css: cssUrl, site: themeUrl } }),
    );
  }
  lap("render");

  // 7. Files for the host: `_redirects` (Cloudflare/Netlify format) from the config's redirects.
  await writeText(
    o.out,
    "/_redirects",
    Object.entries(config.redirects ?? {})
      .map(([from, to]) => `${from} ${to} 301\n`)
      .join(""),
  );

  // Security headers, robots.txt and the sitemap.
  const scriptHashes = new Set<string>();
  for (const { html } of written) {
    for (const text of inlineScripts(html)) scriptHashes.add(await cspHash(text));
  }
  const csp = contentSecurityPolicy({
    scriptHashes: [...scriptHashes].sort(),
    statisticsOrigin:
      config.analytics && !o.preview ? new URL(config.analytics.src).origin : undefined,
    extension: config.csp,
  });
  await writeText(o.out, "/_headers", headersFile({ config, preview: !!o.preview, csp }));
  await writeText(o.out, "/robots.txt", robotsTxt({ origin, preview: !!o.preview }));
  if (origin) {
    await writeText(
      o.out,
      "/sitemap.xml",
      sitemapXml(
        origin,
        written.map((w) => w.path),
      ),
    );
  }

  // 8. What was built, from what.
  await writeText(
    o.out,
    "/build.json",
    `${JSON.stringify(
      {
        repo: o.repo,
        commit: o.commit,
        preview: !!o.preview,
        builtAt: new Date().toISOString(),
        packages: stats,
        pages: pages.map((p) => ({
          slug: p.slug,
          title: p.title,
          source: p.source,
          cells: p.cells,
        })),
      },
      null,
      2,
    )}\n`,
  );
  return { pages, problems, timings, packages: stats };
}

/** The page whose cells module the bundler names `path` (`/entries/page-<i>.js`), if any. */
function pageOfEntry(path: string | undefined, pages: PageModel[]): string | undefined {
  const i = path?.match(/(?:^|[/~])entries\/page-(\d+)\.js$/)?.[1];
  return i === undefined ? undefined : pages[Number(i)]?.source;
}

/** The project file (`site/site.config.ts`) the bundler names `path` (`~/project/…`), if any. */
function projectFile(path: string | undefined): string | undefined {
  return path?.match(/^~?\/project\/(.+)$/)?.[1];
}

/**
 * esbuild's failure as problems: an import that cannot be resolved names the specifier, under the
 * page `pageOf` gives the importing file (a page whose cell imports it, a project file), else
 * under `build` with the importing file. Other errors keep esbuild's text. `undefined` when the
 * error is not esbuild's.
 */
function bundleProblems(
  error: unknown,
  pageOf: (file: string | undefined) => string | undefined,
): Problem[] | undefined {
  const errors = (error as { errors?: { text: string; location?: { file: string } | null }[] })
    ?.errors;
  if (!Array.isArray(errors) || !errors.length) return undefined;
  return errors.map(({ text, location }) => {
    const file = location?.file.replace(/^[\w-]+:/, "");
    const plain = text.replace(/^\[plugin: [^\]]*\] /, "");
    const m = plain.match(
      /^Could not resolve "((?:[^"\\]|\\.)*)"(?: \(imported by [^)]*\))?(?:: (.*))?$/s,
    );
    const message = m ? `cannot resolve import "${m[1]}"${m[2] ? `: ${m[2]}` : ""}` : plain;
    const page = pageOf(file);
    if (page) return { page, message };
    return { page: "build", message: file ? `${message} (in ${file})` : message };
  });
}

/** Imports asking a pinned package at a range its pin does not satisfy: the pin was kept. */
function pinProblems(conflicts: PinConflict[], pages: PageModel[]): Problem[] {
  return conflicts.map((c) => ({
    page: pageOfEntry(c.importer, pages) ?? c.importer,
    message: `import "npm:${c.name}@${c.range}": ${c.name} is pinned to ${c.pinned} for the whole site`,
  }));
}

/** The files pages link relatively (`resolveRelativeLinks`), copied to their site paths. */
async function writeMedia(o: GenerateOptions, media: MediaCopies): Promise<void> {
  for (const [to, from] of media)
    await writeBytes(o.out, `/${to}`, await readBytes(o.source, `/${from}`));
}

/** A data file named `name.ext.ts` (or `.js`) is a loader whose result becomes `name.ext`. */
const LOADER = /^(.+\.\w+)\.(ts|js)$/;

async function writeData(
  o: GenerateOptions,
  bundler: ReturnType<typeof createBundler>,
  problems: Problem[],
): Promise<void> {
  const files = new CompositeFilesApi(o.source, "/site");
  for (const rel of await listFiles(o.source, "/site/data")) {
    const loader = rel.match(LOADER);
    if (!loader) {
      await writeBytes(o.out, `/data/${rel}`, await readBytes(o.source, `/site/data/${rel}`));
      continue;
    }
    let code: string;
    try {
      code = await bundler.bundle(`/project/site/data/${rel}`, { platform: "neutral" });
    } catch (e) {
      const found = bundleProblems(e, projectFile);
      problems.push(
        ...(found ?? [
          { page: `site/data/${rel}`, message: `data loader failed: ${(e as Error).message}` },
        ]),
      );
      continue;
    }
    try {
      const mod = await importCode<{
        default: (ctx: { files: FilesApi; fetch: typeof fetch }) => unknown;
      }>(code);
      const value = await mod.default({ files, fetch: o.fetch ?? fetch });
      await writeText(
        o.out,
        `/data/${loader[1]}`,
        typeof value === "string" ? value : JSON.stringify(value, null, 2),
      );
    } catch (e) {
      problems.push({
        page: `site/data/${rel}`,
        message: `data loader failed: ${(e as Error).message}`,
      });
    }
  }
}
