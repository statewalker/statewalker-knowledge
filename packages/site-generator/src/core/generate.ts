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
import { pinnedPackages } from "./packages.ts";
import { buildNav, collectPages, type PageModel, type Problem } from "./pages.ts";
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
  repo?: string;
  commit?: string;
  log?: (msg: string) => void;
  /** Runs TypeDoc for the config's `api` packages (a Node host passes `runTypedoc`). */
  typedoc?: TypedocRunner;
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

const SITE_GENERATOR_MODULE = "export const defineSite = (config) => config;\n";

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
  const config = (
    await importCode<{ default: SiteConfig }>(
      await bundler.bundle("/project/site/site.config.ts", { platform: "neutral" }),
    )
  ).default;
  ws.aliases["@site"] = "/project/site";
  ws.aliases["@statewalker/site-theme"] = "/theme/src";
  // Workspace packages: cells and site components import the project's source, not npm.
  for (const [name, entry] of Object.entries(config.packages ?? {})) {
    if (!(await o.source.exists(`/${entry}`)))
      problems.push({ page: "site.config.ts", message: `package ${name}: ${entry} not found` });
    ws.aliases[name] = `/project/${entry}`;
  }
  lap("config");

  // 2. Page models and navigation.
  const pages = await collectPages(o.source, config, problems);
  const nav = buildNav(pages, config, problems);
  const api = await collectApiPages(config, o.typedoc, problems);
  pages.push(...api.pages);
  nav.push(...api.nav);
  lap("pages");

  // Data: static files copied, loaders (`name.ext.ts`) run with the site's files and fetch only.
  if (!problems.length) await writeData(o, bundler, problems);
  lap("data");
  if (problems.length) return { pages, problems, timings, packages: stats };

  // 3. The theme's server renderer: React components bundled once, rendered per page.
  const renderEntry = await bundler.entry(
    "render.tsx",
    [
      `import { createElement } from "react";`,
      `import { renderToString } from "react-dom/server";`,
      `import { Layout } from "@statewalker/site-theme/Layout";`,
      `export function render(props) { return "<!doctype html>" + renderToString(createElement(Layout, props)); }`,
    ].join("\n"),
  );
  const { render } = await importCode<{ render: (props: unknown) => string }>(
    await bundler.bundle(renderEntry),
  );
  lap("theme");

  // 4. One cell module per page with live cells.
  const scripts = new Map<string, string>();
  for (const p of pages) {
    if (!p.cellsModule) continue;
    const name = p.slug.replace(/\//g, "-") || "index";
    const entry = await bundler.entry(`page-${name}.js`, p.cellsModule);
    const code = await bundler.bundle(entry, { minify: true });
    const url = `/_assets/${name}-${hash(code)}.js`;
    await writeText(o.out, url, code);
    scripts.set(p.slug, url);
  }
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
    overrideCss: config.themeOverride
      ? await tryReadText(o.source, `/site/${config.themeOverride}`)
      : undefined,
    sources,
  });
  const cssUrl = `/_assets/site-${hash(css)}.css`;
  await writeText(o.out, cssUrl, css);
  lap("css");

  // 6. Pages: static HTML from the theme.
  const site = {
    title: config.title,
    description: config.description,
    url: config.url,
    lang: config.lang ?? "en",
    commit: o.commit,
    repo: o.repo ?? "",
  };
  for (const p of pages) {
    const html = render({
      page: { title: p.title, description: p.description, slug: p.slug, source: p.source },
      nav,
      site,
      html: p.html,
      assets: { css: cssUrl, script: scripts.get(p.slug) },
    });
    await writeText(o.out, p.slug ? `/${p.slug}/index.html` : "/index.html", html);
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

  // 8. What was built, from what.
  await writeText(
    o.out,
    "/build.json",
    `${JSON.stringify(
      {
        repo: o.repo,
        commit: o.commit,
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
    try {
      const mod = await importCode<{
        default: (ctx: { files: FilesApi; fetch: typeof fetch }) => unknown;
      }>(await bundler.bundle(`/project/site/data/${rel}`, { platform: "neutral" }));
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
