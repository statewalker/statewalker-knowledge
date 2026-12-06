import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import starlight from "@astrojs/starlight";
import type { AstroInlineConfig } from "astro";
import { BASE_DESIGN, loadDesign, resolveDesign } from "./design.ts";
import { readSiteConfig } from "./site-config.ts";
import { contentPlugin, designContractPlugin, editBaseUrl, starlightOptions } from "./starlight.ts";

export * from "./design.ts";
export * from "./site-config.ts";
export * from "./starlight.ts";

/** The kit's files, beside `dist/`. */
const kitDir = fileURLToPath(new URL("..", import.meta.url));
/** The one Astro project every site is built with: a site folder is its input. */
export const projectDir = join(kitDir, "project");
const baseCss = join(kitDir, "design", "base.css");
const landingEntrypoint = fileURLToPath(new URL("./landing.mjs", import.meta.url));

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
}

/** Reads the options the kit's `astro.config.mjs` was started with (see {@link runSite}). */
function envOptions(): SiteOptions {
  const siteDir = process.env.SITE_DIR;
  if (!siteDir) throw new Error("SITE_DIR is not set: run the site through sw-site");
  return {
    siteDir,
    design: process.env.SITE_DESIGN || undefined,
    outDir: process.env.SITE_OUT || undefined,
  };
}

/** The Astro configuration of the site named by `SITE_DIR`: the kit's `astro.config.mjs`. */
export async function siteAstroConfig() {
  const { siteDir, design: override, outDir } = envOptions();
  const site = readSiteConfig(siteDir);
  const design = resolveDesign(siteDir, site, override);
  const designPlugin = await loadDesign(design, baseCss);
  // Read by the route middleware (landing.ts) to set each page's edit link.
  process.env.SITE_EDIT_BASE = site.repo ? editBaseUrl(site) : "";
  process.env.SITE_PROJECT_DIR = projectDir;
  return {
    site: site.url,
    publicDir: join(siteDir, "public"),
    outDir: outDir ?? join(siteDir, "dist"),
    // Rendered Markdown is cached with the design's code theme in it: one cache per design.
    cacheDir: join(siteDir, ".cache", `astro-${design.key}`),
    vite: { server: { fs: { allow: [siteDir, kitDir] } } },
    integrations: [
      starlight({
        ...starlightOptions(site, join(siteDir, "content")),
        // Starlight's Markdown transforms (asides, heading anchors) run only inside these folders.
        markdown: { processedDirs: [join(siteDir, "content")] },
        plugins: [
          designPlugin,
          designContractPlugin(design.name),
          contentPlugin(landingEntrypoint),
        ],
      }),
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
function prepare(options: SiteOptions): AstroInlineConfig {
  const siteDir = resolve(options.siteDir);
  readSiteConfig(siteDir); // fail before Astro starts, naming the field
  process.env.SITE_DIR = siteDir;
  process.env.SITE_DESIGN =
    options.design === BASE_DESIGN ? BASE_DESIGN : options.design ? resolve(options.design) : "";
  process.env.SITE_OUT = options.outDir ? resolve(options.outDir) : "";
  claimDotAstro(`${siteDir}\n${process.env.SITE_DESIGN}`);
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
  await build(prepare(options));
  return { outDir: process.env.SITE_OUT || join(resolve(options.siteDir), "dist") };
}

/** `sw-site dev`: serves the site, reloading on edits. */
export async function devSite(
  options: SiteOptions,
): Promise<Awaited<ReturnType<typeof import("astro")["dev"]>>> {
  const { dev } = await import("astro");
  return dev(prepare(options));
}

/** `sw-site preview`: serves a built site. */
export async function previewSite(
  options: SiteOptions,
): Promise<Awaited<ReturnType<typeof import("astro")["preview"]>>> {
  const { preview } = await import("astro");
  return preview(prepare(options));
}
