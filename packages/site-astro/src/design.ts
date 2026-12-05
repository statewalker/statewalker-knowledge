import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { StarlightPlugin } from "@astrojs/starlight/types";
import type { SiteConfig } from "./site-config.ts";

/** The kit's own design, used when a site has none. */
export const BASE_DESIGN = "base";

/**
 * A design: a module whose default export is a Starlight plugin, or a function returning one.
 * It sets CSS (`customCss`), component and layout overrides (`components`) and the code theme
 * (`expressiveCode`), and never reads content.
 */
export type DesignModule = { default: StarlightPlugin | (() => StarlightPlugin) };

export interface ResolvedDesign {
  /** `base`, or the design's folder or file name. */
  name: string;
  /** The design module's file, or `base`. */
  path: string;
  /** Stable per design: separates the caches of one site built under several designs. */
  key: string;
}

const ENTRIES = ["index.ts", "index.mts", "index.js", "index.mjs"];

function designFile(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  if (!statSync(path).isDirectory()) return path;
  return ENTRIES.map((e) => join(path, e)).find((f) => existsSync(f));
}

/**
 * Which design a build uses: `override` (`--design`: a path from the current directory, or
 * `base`), else `site.json` `design` (from the site folder), else the site's `design/` folder,
 * else the kit's base design. A design that is named but missing is an error.
 */
export function resolveDesign(
  siteDir: string,
  site: SiteConfig,
  override?: string,
): ResolvedDesign {
  const named = override ?? site.design;
  if (named === BASE_DESIGN || (!named && !designFile(join(siteDir, "design"))))
    return { name: BASE_DESIGN, path: BASE_DESIGN, key: BASE_DESIGN };
  const where = override ? resolve(override) : resolve(siteDir, named ?? "design");
  const file = designFile(where);
  if (!file)
    throw new Error(
      `design not found: ${where} (a folder with ${ENTRIES.join(", ")}, or a module file)`,
    );
  const name = basename(where).replace(/\.[cm]?[jt]s$/, "");
  const key = `${name}-${createHash("sha256").update(file).digest("hex").slice(0, 8)}`;
  return { name, path: file, key };
}

/** The base design: Starlight's look with the kit's tokens. */
export function baseDesign(cssPath: string): StarlightPlugin {
  return {
    name: "@statewalker/site-astro/design-base",
    hooks: {
      "config:setup"({ config, updateConfig }) {
        updateConfig({ customCss: [...(config.customCss ?? []), cssPath] });
      },
    },
  };
}

/** Loads a design's Starlight plugin. */
export async function loadDesign(
  design: ResolvedDesign,
  cssPath: string,
): Promise<StarlightPlugin> {
  if (design.path === BASE_DESIGN) return baseDesign(cssPath);
  const mod = (await import(pathToFileURL(design.path).href)) as DesignModule;
  const plugin = typeof mod.default === "function" ? mod.default() : mod.default;
  if (!plugin?.name || !plugin.hooks)
    throw new Error(`design ${design.path}: its default export is not a Starlight plugin`);
  return plugin;
}
