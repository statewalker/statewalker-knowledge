import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import starlight from "@astrojs/starlight";
import type { AstroInlineConfig } from "astro";
import { blogPlugin, blogPostsById, blogPrefix } from "./blog.ts";
import { freshCache, renderFingerprint } from "./cache.ts";
import { observableCells } from "./cells/index.ts";
import { BASE_DESIGN, loadDesign, resolveDesign } from "./design.ts";
import { generatedPublic } from "./generated-public.ts";
import {
  expandNav,
  generatedDir,
  generatedPublicDir,
  readGeneratedNav,
  repoRootOf,
  runGenerators,
} from "./generators.ts";
import { installSiteDependencies } from "./install.ts";
import { repoLinks } from "./links.ts";
import { llmsRoutes } from "./llms.ts";
import { pageSources, pageUrl, sitePages } from "./pages.ts";
import { readSiteConfig } from "./site-config.ts";
import { checkKitFiles, imageUrl, standardOutputs } from "./standard.ts";
import { contentPlugin, designContractPlugin, editBaseUrl, starlightOptions } from "./starlight.ts";
import { phoneTables } from "./tables.ts";

export * from "./blog.ts";
export * from "./cells/index.ts";
export * from "./design.ts";
export * from "./generators.ts";
export * from "./install.ts";
export * from "./links.ts";
export * from "./llms.ts";
export * from "./pages.ts";
export * from "./site-config.ts";
export * from "./standard.ts";
export * from "./starlight.ts";

/** The kit's files, beside `dist/`. */
const kitDir = fileURLToPath(new URL("..", import.meta.url));
/** The one Astro project every site is built with: a site folder is its input. */
export const projectDir = join(kitDir, "project");
const landingEntrypoint = fileURLToPath(new URL("./landing.mjs", import.meta.url));
const seoEntrypoint = fileURLToPath(new URL("./seo.mjs", import.meta.url));
const llmsEntrypoint = fileURLToPath(new URL("./llms-route.mjs", import.meta.url));
const footer = join(projectDir, "src", "components", "Footer.astro");
/** The cells' browser side: compiled by Vite with the site. */
const cellsClient = join(projectDir, "src", "cells", "client.ts");
const cellsCss = join(projectDir, "src", "cells", "cells.css");
const tablesCss = join(projectDir, "src", "tables.css");
const codeCss = join(projectDir, "src", "code.css");
const markdownContent = join(projectDir, "src", "components", "MarkdownContent.astro");
/** The same with starlight-blog's post parts: only for a site with a blog. */
const blogMarkdownContent = join(projectDir, "src", "components", "BlogMarkdownContent.astro");

export interface SiteOptions {
  /** The site folder: `site.json`, `content/`, optionally `i18n/`, `public/`, `design/`. */
  siteDir: string;
  /** `--design`: a design folder or module (from the current directory), or `base`. */
  design?: string;
  /** Where `build` writes (default `<site>/dist`). */
  outDir?: string;
  /** Astro's log level (default `info`). */
  logLevel?: AstroInlineConfig["logLevel"];
  /** `dev` and `preview`: the port (default Astro's, 4321). */
  port?: number;
  host?: string | boolean;
  /**
   * A preview build (a pull request's): `noindex` three ways (meta, `X-Robots-Tag`, robots.txt)
   * and no statistics.
   */
  preview?: boolean;
}

/** The outermost `node_modules` folders the kit's own packages are installed in (real paths). */
function packageRoots(): string[] {
  const roots = new Set<string>();
  for (const pkg of ["@observablehq/notebook-kit", "@astrojs/starlight", "react"]) {
    try {
      const file = realpathSync(fileURLToPath(import.meta.resolve(`${pkg}/package.json`)));
      const at = file.indexOf(`${sep}node_modules${sep}`);
      if (at >= 0) roots.add(file.slice(0, at + `${sep}node_modules`.length));
    } catch {
      // not resolvable from here: Vite resolves it from the site or not at all
    }
  }
  return [...roots];
}

/** Reads the options the kit's `astro.config.mjs` was started with (see {@link runSite}). */
function envOptions(): SiteOptions {
  const siteDir = process.env.SITE_DIR;
  if (!siteDir) throw new Error("SITE_DIR is not set: run the site through sw-site");
  return {
    siteDir,
    design: process.env.SITE_DESIGN || undefined,
    outDir: process.env.SITE_OUT || undefined,
    preview: process.env.SITE_PREVIEW === "1",
  };
}

/** The Astro configuration of the site named by `SITE_DIR`: the kit's `astro.config.mjs`. */
/** The kit's own version, from its package.json (beside `src/` and `dist/`). */
const kitVersion = () =>
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version as string;

export async function siteAstroConfig() {
  const { siteDir, design: override, outDir, preview = false } = envOptions();
  const config = readSiteConfig(siteDir);
  const siteFile = join(siteDir, "site.json");
  // The generators ran before Astro started (see prepare): their sidebar entries take the place
  // of the `{ generated }` items.
  const site = {
    ...config,
    nav: expandNav(config, readGeneratedNav(siteDir), siteFile, {
      strict: process.env.SITE_GENERATED === "1",
    }),
  };
  const repoRoot = repoRootOf(siteDir, site);
  const pages = sitePages(siteDir, site);
  const design = resolveDesign(siteDir, site, override);
  const designPlugin = await loadDesign(design);
  // Read by the route middleware (landing.ts) to set each page's edit link.
  process.env.SITE_EDIT_BASE = site.repo ? editBaseUrl(site) : "";
  process.env.SITE_REPO_ROOT = repoRoot;
  process.env.SITE_REPO_EDIT_BASE = site.repo
    ? `https://github.com/${site.repo}/edit/${site.branch ?? "main"}/`
    : "";
  process.env.SITE_PROJECT_DIR = projectDir;
  // Read by the footer and the SEO middleware (seo.ts).
  process.env.SITE_PRIVACY = site.privacy ?? "";
  process.env.SITE_DESCRIPTION = site.description ?? "";
  process.env.SITE_IMAGE = imageUrl(site) ?? "";
  // Read by the SEO middleware: the blog's pages get starlight-blog's structured data instead.
  process.env.SITE_BLOG_PREFIX = site.blog ? blogPrefix(site.blog) : "";
  // A blog's pages render differently (its schema, the cells' code kept for the feed).
  const cacheDir = join(siteDir, ".cache", `astro-${design.key}${site.blog ? "-blog" : ""}`);
  freshCache(
    cacheDir,
    renderFingerprint(kitVersion(), design.path === BASE_DESIGN ? undefined : design.path),
  );
  return {
    site: site.url,
    // The site's own files; the generators' are served beside them (generatedPublic).
    publicDir: join(siteDir, "public"),
    outDir: outDir ?? join(siteDir, "dist"),
    // Rendered Markdown is cached with the design's code theme in it: one cache per design.
    cacheDir,
    vite: {
      // Setting `allow` replaces Vite's default (the workspace root): the kit's packages may sit
      // outside the kit (pnpm's store, a workspace's root node_modules).
      server: { fs: { allow: [siteDir, repoRoot, kitDir, ...packageRoots()] } },
      // Cells import the site's own code as `@site/lib/...`, and what the generators wrote as
      // `@generated/data/...`.
      resolve: {
        alias: [
          { find: /^@site\//, replacement: `${siteDir}/` },
          { find: /^@generated\//, replacement: `${generatedDir(siteDir)}/` },
          // site.json `aliases`: exact specifiers, as a runtime's own modules are named.
          ...Object.entries(site.aliases ?? {}).map(([name, to]) => ({
            find: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
            replacement: resolve(siteDir, to),
          })),
        ],
      },
    },
    integrations: [
      starlight({
        ...starlightOptions(site, join(siteDir, "content"), { preview }),
        // Starlight's Markdown transforms (asides, heading anchors) run only inside these folders.
        markdown: {
          processedDirs: [...new Set(pageSources(siteDir, site).map((src) => src.base))],
        },
        plugins: [
          designPlugin,
          designContractPlugin(design.name),
          contentPlugin({
            landingEntrypoint,
            seoEntrypoint,
            markdownContent: site.blog ? blogMarkdownContent : markdownContent,
            footer,
            css: [cellsCss, tablesCss, codeCss],
          }),
          // After the kit's plugin: starlight-blog finds the kit's MarkdownContent and keeps it.
          ...(site.blog ? [blogPlugin(site.blog)] : []),
        ],
      }),
      ...(site.blog ? [blogPostsById()] : []),
      observableCells({
        siteDir,
        kitDir,
        cacheDir,
        clientPath: cellsClient,
        sources: Boolean(site.blog),
        repoRoot,
      }),
      generatedPublic({ siteDir, dir: generatedPublicDir(siteDir) }),
      phoneTables(),
      repoLinks({
        pages: new Map([...pages.values()].map((p) => [p.file, pageUrl(p.id)])),
        repoRoot,
        blobBase: site.repo
          ? `https://github.com/${site.repo}/blob/${site.branch ?? "main"}/`
          : undefined,
      }),
      // /llms.txt and /llms-full.txt, unless the site switches them off.
      ...(site.llms === false ? [] : [llmsRoutes(llmsEntrypoint)]),
      // Last: it reads every page the build wrote.
      standardOutputs({ site, preview }),
    ],
  };
}

/**
 * Astro keeps the dev content store in `<root>/.astro/` whatever `cacheDir` says, and the root is
 * the kit, shared by every site: drop it when the site or the design changes.
 */
function claimDotAstro(owner: string) {
  const dir = join(projectDir, ".astro");
  const marker = join(dir, "site-astro-owner");
  if (existsSync(marker) && readFileSync(marker, "utf8") === owner) return;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(marker, owner);
}

/** Points the kit's Astro project at a site. Astro reads its configuration from the environment. */
async function prepare(
  options: SiteOptions,
  { generate = true }: { generate?: boolean } = {},
): Promise<AstroInlineConfig> {
  const siteDir = resolve(options.siteDir);
  const site = readSiteConfig(siteDir); // fail before Astro starts, naming the field
  checkKitFiles(siteDir, site);
  installSiteDependencies(siteDir);
  if (generate) {
    // Generators write pages and sidebar entries before Astro reads either.
    const nav = await runGenerators(siteDir, site, (line) => {
      if (options.logLevel !== "error" && options.logLevel !== "silent") console.log(line);
    });
    expandNav(site, nav, join(siteDir, "site.json"));
    sitePages(siteDir, site);
  }
  process.env.SITE_GENERATED = generate ? "1" : "";
  process.env.SITE_DIR = siteDir;
  process.env.SITE_DESIGN =
    options.design === BASE_DESIGN ? BASE_DESIGN : options.design ? resolve(options.design) : "";
  process.env.SITE_OUT = options.outDir ? resolve(options.outDir) : "";
  process.env.SITE_PREVIEW = options.preview ? "1" : "";
  claimDotAstro(`${siteDir}\n${process.env.SITE_DESIGN}${site.blog ? "\nblog" : ""}`);
  return {
    root: projectDir,
    logLevel: options.logLevel ?? "info",
    ...(options.port !== undefined || options.host !== undefined
      ? { server: { port: options.port, host: options.host } }
      : {}),
  };
}

/** `sw-site build`: writes the static site. */
export async function buildSite(options: SiteOptions): Promise<{ outDir: string }> {
  const { build } = await import("astro");
  const config = await prepare(options);
  // An `outDir` outside the working directory sends Astro's server bundle to `<cwd>/.astro/`,
  // which imports React from there: build from the kit's project, which resolves the kit's
  // packages, and leave the caller's folder alone (statewalker-root#571). Paths are absolute
  // by now.
  const cwd = process.cwd();
  process.chdir(projectDir);
  try {
    await build(config);
  } finally {
    process.chdir(cwd);
  }
  return { outDir: process.env.SITE_OUT || join(resolve(options.siteDir), "dist") };
}

/** `sw-site dev`: serves the site, reloading on edits. */
export async function devSite(
  options: SiteOptions,
): Promise<Awaited<ReturnType<typeof import("astro")["dev"]>>> {
  const { dev } = await import("astro");
  return dev(await prepare(options));
}

/** `sw-site preview`: serves a built site. */
export async function previewSite(
  options: SiteOptions,
): Promise<Awaited<ReturnType<typeof import("astro")["preview"]>>> {
  const { preview } = await import("astro");
  return preview(await prepare(options, { generate: false }));
}
