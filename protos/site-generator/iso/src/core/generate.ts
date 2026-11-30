// The isomorphic site generator: a project FilesApi in, a site FilesApi out. No `node:*` imports;
// the hosts (../hosts/node.ts, ../hosts/browser.ts) supply esbuild, the FilesApi instances and fetch.
import type { Esbuild } from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import type { SiteConfig } from "../../../src/config.ts";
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
import { buildCss } from "./styles.ts";

export interface GenerateOptions {
  /** The project: the folder that holds `site/`, as a FilesApi (a commit, a folder, memory). */
  source: FilesApi;
  /** Where the site is written. */
  out: FilesApi;
  /** The theme package's files. */
  theme: FilesApi;
  /** The package store: npm packages downloaded once and kept here. */
  cache: FilesApi;
  /** Versions every page gets (React, notebook-kit, Inputs, Plot, Tailwind…). */
  pins: Record<string, string>;
  esbuild: Esbuild;
  fetch?: typeof fetch;
  preview?: boolean;
  checkOnly?: boolean;
  repo?: string;
  commit?: string;
  log?: (msg: string) => void;
}

export interface GenerateResult {
  pages: PageModel[];
  problems: Problem[];
  timings: Record<string, number>;
  packages: { cached: number; fetched: number };
}

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export async function generate(o: GenerateOptions): Promise<GenerateResult> {
  const log = o.log ?? (() => {});
  const timings: Record<string, number> = {};
  let t = Date.now();
  const lap = (name: string) => {
    const now = Date.now();
    timings[name] = now - t;
    t = now;
    log(`${name}: ${timings[name]} ms`);
  };
  const stats = { cached: 0, fetched: 0 };
  const store = pinnedPackages({ cache: o.cache, pins: o.pins, fetch: o.fetch, stats });
  const ws = await createWorkspace({
    project: o.source,
    theme: o.theme,
    pins: o.pins,
    aliases: { "@statewalker/site-generator": "/entries/site-generator.js" },
  });
  const bundler = createBundler(o.esbuild, ws, store);
  await bundler.entry("site-generator.js", "export const defineSite = (config) => config;\n");

  // 1. The config: TypeScript, bundled and imported like any module.
  const problems: Problem[] = [];
  const config = (
    await importCode<{ default: SiteConfig }>(
      await bundler.bundle("/project/site/site.config.ts", { platform: "neutral" }),
    )
  ).default;
  ws.aliases["@site"] = "/project/site";
  ws.aliases["@statewalker/site-theme"] = "/theme";
  for (const [name, entry] of Object.entries(config.packages ?? {})) {
    if (!(await o.source.exists(`/${entry}`)))
      problems.push({ page: "site.config.ts", message: `package ${name}: ${entry} not found` });
    ws.aliases[name] = `/project/${entry}`;
  }
  lap("config");

  // 2. Page models and navigation.
  const pages = await collectPages(o.source, config, problems);
  const nav = buildNav(pages, config, problems);
  lap("pages");
  if (o.checkOnly || problems.length) return { pages, problems, timings, packages: stats };

  // 3. Data: static files copied, loaders run with the site's FilesApi and fetch only.
  for (const rel of await listFiles(o.source, "/site/data")) {
    const loader = rel.match(/^(.+\.\w+)\.(ts|js)$/);
    if (!loader) {
      await writeBytes(o.out, `/data/${rel}`, await readBytes(o.source, `/site/data/${rel}`));
      continue;
    }
    try {
      const mod = await importCode<{
        default: (ctx: { files: FilesApi; fetch: typeof fetch }) => unknown;
      }>(await bundler.bundle(`/project/site/data/${rel}`, { platform: "neutral" }));
      const value = await mod.default({ files: o.source, fetch: o.fetch ?? fetch });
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
  lap("data");

  // 4. The theme's server renderer: React components bundled once, rendered per page.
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

  // 5. One client bundle per page with live cells: runtime, Inputs, Plot, React, site components.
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

  // 6. CSS: Tailwind compiled for the classes the theme, the components and the pages use.
  const sources = [...pages.map((p) => p.html + p.cellsModule)];
  for (const rel of await listFiles(o.theme, "/")) {
    if (/\.(tsx?|jsx?)$/.test(rel)) sources.push(await readText(o.theme, `/${rel}`));
  }
  for (const rel of await listFiles(o.source, "/site/components"))
    sources.push(await readText(o.source, `/site/components/${rel}`));
  const css = await buildCss({
    store,
    pins: o.pins,
    themeCss: await readText(o.theme, "/theme.css"),
    overrideCss: config.themeOverride
      ? await tryReadText(o.source, `/site/${config.themeOverride}`)
      : undefined,
    sources,
  });
  const cssUrl = `/_assets/site-${hash(css)}.css`;
  await writeText(o.out, cssUrl, css);
  lap("css");

  // 7. Pages: static HTML from the theme.
  const site = {
    title: config.title,
    description: config.description,
    url: config.url,
    lang: config.lang ?? "en",
    preview: !!o.preview,
    analytics: o.preview ? undefined : config.analytics,
    commit: o.commit,
    repo: o.repo ?? "",
  };
  for (const p of pages) {
    const html = render({
      page: {
        title: p.title,
        description: p.description,
        tags: p.tags,
        slug: p.slug,
        source: p.source,
      },
      nav,
      site,
      html: p.html,
      assets: { css: cssUrl, script: scripts.get(p.slug) },
    });
    await writeText(o.out, p.slug ? `/${p.slug}/index.html` : "/index.html", html);
  }
  lap("render");

  // 8. Files for the host and for search engines.
  const headers = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...(o.preview ? { "X-Robots-Tag": "noindex" } : {}),
    ...config.headers,
  };
  await writeText(
    o.out,
    "/_headers",
    `/*\n${Object.entries(headers)
      .map(([k, v]) => `  ${k}: ${v}`)
      .join("\n")}\n`,
  );
  await writeText(
    o.out,
    "/_redirects",
    `${Object.entries(config.redirects ?? {})
      .map(([from, to]) => `${from} ${to} 301`)
      .join("\n")}\n`,
  );
  const origin = (config.url ?? "").replace(/\/$/, "");
  await writeText(
    o.out,
    "/robots.txt",
    o.preview
      ? "User-agent: *\nDisallow: /\n"
      : `User-agent: *\nAllow: /\n${origin ? `Sitemap: ${origin}/sitemap.xml\n` : ""}`,
  );
  if (origin) {
    const urls = pages.map(
      (p) => `  <url><loc>${origin}/${p.slug}${p.slug ? "/" : ""}</loc></url>`,
    );
    await writeText(
      o.out,
      "/sitemap.xml",
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
    );
  }
  await writeText(
    o.out,
    "/build.json",
    JSON.stringify(
      {
        engine: "isomorphic",
        repo: o.repo,
        commit: o.commit,
        builtAt: new Date().toISOString(),
        preview: !!o.preview,
        timings,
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
    ),
  );
  lap("extras");
  return { pages, problems, timings, packages: stats };
}
