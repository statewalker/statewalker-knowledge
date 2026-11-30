import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { build } from "astro";
import { createJiti } from "jiti";
import type { SiteConfig } from "./config.ts";
import { buildNav, collectPages, type PageModel, type Problem } from "./pages.ts";
import type { Source } from "./source.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
/** Theme packages this prototype knows by name. A real generator installs them from npm. */
const THEMES: Record<string, string> = { "@statewalker/site-theme": join(ROOT, "theme") };
/** notebook-kit's stdlib loads these from esm.sh; the static site bundles them instead. */
const ESM_SH = [
  "@observablehq/inputs",
  "@observablehq/plot",
  "htl",
  "d3-dsv",
  "react",
  "react-dom/client",
  "react/jsx-runtime",
];

/** Rewrites notebook-kit's CSS imports from esm.sh to the bundled packages. */
const localCss = {
  name: "site-generator:local-css",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    if (!id.endsWith(".css") || !code.includes("https://esm.sh/")) return null;
    return code.replace(
      /https:\/\/esm\.sh\/(@observablehq\/inputs)(?:@[\d.]+)?\/dist\/index\.css/g,
      (_m, pkg) => join(ROOT, "node_modules", pkg, "dist", "index.css"),
    );
  },
};

const jiti = createJiti(import.meta.url, {
  alias: { "@statewalker/site-generator": join(HERE, "config.ts") },
  moduleCache: false,
});

export interface GenerateOptions {
  out: string;
  /** A preview build: no statistics script, `noindex` everywhere. */
  preview?: boolean;
  /** Check only: parse, compile cells, resolve snippets and nav; no Astro build. */
  checkOnly?: boolean;
}

export interface GenerateResult {
  pages: PageModel[];
  problems: Problem[];
}

async function loadConfig(projectDir: string): Promise<SiteConfig> {
  const mod = (await jiti.import(join(projectDir, "site", "site.config.ts"))) as {
    default: SiteConfig;
  };
  return mod.default;
}

/** `site/data/`: static files are copied; `name.ext.ts` loaders run at build and write `name.ext`. */
async function buildData(siteDir: string, outDir: string, problems: Problem[]) {
  const dataDir = join(siteDir, "data");
  if (!existsSync(dataDir)) return;
  mkdirSync(outDir, { recursive: true });
  for (const name of readdirSync(dataDir)) {
    const path = join(dataDir, name);
    if (statSync(path).isDirectory()) continue;
    const loader = name.match(/^(.+\.\w+)\.(ts|js)$/);
    if (!loader) {
      cpSync(path, join(outDir, name));
      continue;
    }
    try {
      const mod = (await jiti.import(path)) as { default: () => unknown };
      const value = await mod.default();
      writeFileSync(
        join(outDir, loader[1]),
        typeof value === "string" ? value : JSON.stringify(value, null, 2),
      );
    } catch (e) {
      problems.push({
        page: `site/data/${name}`,
        message: `data loader failed: ${(e as Error).message}`,
      });
    }
  }
}

const astroPage = (p: PageModel, depth: number, nav: unknown, meta: object) => {
  const up = "../".repeat(depth);
  return `---
import Layout from "@statewalker/site-theme/Layout.astro";
import "${up}styles.css";
const page = ${JSON.stringify({ title: p.title, description: p.description, tags: p.tags, slug: p.slug, source: p.source })};
const nav = ${JSON.stringify(nav)};
const site = ${JSON.stringify(meta)};
const html = ${JSON.stringify(p.html)};
---
<Layout page={page} nav={nav} site={site}>
  <Fragment set:html={html} />
</Layout>
${p.cellsModule ? `<script>import "${up}cells/${p.slug || "index"}.js";</script>` : ""}
`;
};

export async function generate(src: Source, opts: GenerateOptions): Promise<GenerateResult> {
  const { projectDir } = src;
  const siteDir = join(projectDir, "site");
  const config = await loadConfig(projectDir);
  const problems: Problem[] = [];
  const pages = collectPages(projectDir, config, problems);
  const nav = buildNav(pages, config, problems);
  const themeName = config.theme ?? "@statewalker/site-theme";
  const themeDir = THEMES[themeName];
  if (!themeDir) problems.push({ page: "site.config.ts", message: `unknown theme: ${themeName}` });
  for (const [name, entry] of Object.entries(config.packages ?? {})) {
    if (!existsSync(join(projectDir, entry)))
      problems.push({ page: "site.config.ts", message: `package ${name}: ${entry} not found` });
  }
  if (opts.checkOnly || problems.length) return { pages, problems };

  // The generated Astro project lives inside the generator, so it resolves the generator's
  // dependencies (Astro, React, the theme's peers): the project's lockfile never sees them.
  const work = join(ROOT, ".work", Buffer.from(projectDir).toString("base64url").slice(-40));
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, "src", "pages"), { recursive: true });
  mkdirSync(join(work, "src", "cells"), { recursive: true });
  await buildData(siteDir, join(work, "public", "data"), problems);
  if (problems.length) return { pages, problems };

  const override = config.themeOverride ? join(siteDir, config.themeOverride) : undefined;
  writeFileSync(
    join(work, "src", "styles.css"),
    [
      `@import "tailwindcss";`,
      `@source "${themeDir}";`,
      `@source "${siteDir}";`,
      `@import "@observablehq/notebook-kit/inspector.css";`,
      `@import "${join(themeDir, "theme.css")}";`,
      override && existsSync(override) ? `@import "${override}";` : "",
    ].join("\n"),
  );
  const meta = {
    title: config.title,
    description: config.description,
    url: config.url,
    lang: config.lang ?? "en",
    preview: !!opts.preview,
    analytics: opts.preview ? undefined : config.analytics,
    commit: src.commit,
    repo: src.repo,
  };
  for (const p of pages) {
    const file = p.slug ? `${p.slug}.astro` : "index.astro";
    const depth = file.split("/").length;
    mkdirSync(dirname(join(work, "src", "pages", file)), { recursive: true });
    writeFileSync(join(work, "src", "pages", file), astroPage(p, depth, nav, meta));
    if (p.cellsModule) {
      const cells = join(work, "src", "cells", `${p.slug || "index"}.js`);
      mkdirSync(dirname(cells), { recursive: true });
      writeFileSync(cells, p.cellsModule);
    }
  }

  const alias: Record<string, string> = {
    "@statewalker/site-theme": themeDir,
    "@site": siteDir,
  };
  for (const [name, entry] of Object.entries(config.packages ?? {}))
    alias[name] = join(projectDir, entry);
  const out = resolve(opts.out);
  await build({
    root: work,
    configFile: false,
    logLevel: "warn",
    outDir: out,
    site: config.url,
    trailingSlash: "always",
    build: { format: "directory" },
    integrations: [react()],
    vite: {
      plugins: [localCss, tailwindcss()],
      resolve: {
        alias: [
          ...ESM_SH.map((m) => ({ find: `https://esm.sh/${m}`, replacement: m })),
          ...Object.entries(alias).map(([find, replacement]) => ({ find, replacement })),
        ],
        dedupe: ["react", "react-dom"],
      },
      server: { fs: { allow: [ROOT, projectDir] } },
      build: { chunkSizeWarningLimit: 4000 },
    },
  });
  writeExtras(out, pages, config, meta, opts);
  return { pages, problems };
}

function writeExtras(
  out: string,
  pages: PageModel[],
  config: SiteConfig,
  meta: { commit?: string; repo: string },
  opts: GenerateOptions,
) {
  const headers = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...(opts.preview ? { "X-Robots-Tag": "noindex" } : {}),
    ...config.headers,
  };
  writeFileSync(
    join(out, "_headers"),
    `/*\n${Object.entries(headers)
      .map(([k, v]) => `  ${k}: ${v}`)
      .join("\n")}\n`,
  );
  writeFileSync(
    join(out, "_redirects"),
    Object.entries(config.redirects ?? {})
      .map(([from, to]) => `${from} ${to} 301`)
      .join("\n") + "\n",
  );
  const origin = (config.url ?? "").replace(/\/$/, "");
  writeFileSync(
    join(out, "robots.txt"),
    opts.preview
      ? "User-agent: *\nDisallow: /\n"
      : `User-agent: *\nAllow: /\n${origin ? `Sitemap: ${origin}/sitemap.xml\n` : ""}`,
  );
  if (origin) {
    const urls = pages.map(
      (p) => `  <url><loc>${origin}/${p.slug}${p.slug ? "/" : ""}</loc></url>`,
    );
    writeFileSync(
      join(out, "sitemap.xml"),
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
    );
  }
  writeFileSync(
    join(out, "build.json"),
    JSON.stringify(
      {
        repo: meta.repo,
        commit: meta.commit,
        builtAt: new Date().toISOString(),
        preview: !!opts.preview,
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
}
