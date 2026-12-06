import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import react from "@astrojs/react";
import type { StarlightPlugin } from "@astrojs/starlight/types";
import tailwindcss from "@tailwindcss/vite";
import type { AstroIntegration } from "astro";
import { resolveKitFromSite } from "./kit-resolve.ts";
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

/** shadcn/ui's theme contract: the variables a ui.shadcn.com theme defines. */
export const SHADCN_TOKENS = [
  "--radius",
  "--background",
  "--foreground",
  "--card",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--primary",
  "--primary-foreground",
  "--secondary",
  "--secondary-foreground",
  "--muted",
  "--muted-foreground",
  "--accent",
  "--accent-foreground",
  "--destructive",
  "--border",
  "--input",
  "--ring",
  "--chart-1",
  "--chart-2",
  "--chart-3",
  "--chart-4",
  "--chart-5",
  "--sidebar",
  "--sidebar-foreground",
  "--sidebar-primary",
  "--sidebar-primary-foreground",
  "--sidebar-accent",
  "--sidebar-accent-foreground",
  "--sidebar-border",
  "--sidebar-ring",
] as const;

/** Starlight's tokens the base design derives from shadcn/ui's (design/starlight.css). */
export const STARLIGHT_DERIVED_TOKENS = [
  "--sl-font",
  "--sl-font-mono",
  "--sl-color-accent-low",
  "--sl-color-accent",
  "--sl-color-accent-high",
  "--sl-color-white",
  "--sl-color-gray-1",
  "--sl-color-gray-2",
  "--sl-color-gray-3",
  "--sl-color-gray-4",
  "--sl-color-gray-5",
  "--sl-color-gray-6",
  "--sl-color-gray-7",
  "--sl-color-black",
  "--sl-color-text",
  "--sl-color-text-accent",
  "--sl-color-text-invert",
  "--sl-color-bg",
  "--sl-color-bg-nav",
  "--sl-color-bg-sidebar",
  "--sl-color-bg-inline-code",
  "--sl-color-bg-accent",
  "--sl-color-hairline-light",
  "--sl-color-hairline",
  "--sl-color-hairline-shade",
  "--sl-color-backdrop-overlay",
] as const;

/** The base design's files, beside `dist/` and `src/`. */
const designDir = fileURLToPath(new URL("../design/", import.meta.url));

/** Tailwind v4 through Vite, for the design's stylesheets and components. */
const tailwind = (): AstroIntegration => ({
  name: "@statewalker/site-astro/tailwind",
  hooks: {
    "astro:config:setup"({ updateConfig }) {
      updateConfig({ vite: { plugins: [tailwindcss()] } });
    },
  },
});

export interface BaseDesignOptions {
  /**
   * The theme: a stylesheet of shadcn/ui's variables, a `:root` block and a `.dark` block, as
   * ui.shadcn.com/themes gives them (default: the kit's, `design/tokens.css`). An absolute
   * path, such as `new URL("./theme.css", import.meta.url).pathname`: the kit builds from its own
   * folder, so a relative one would not name the design's file.
   */
  tokens?: string;
}

/**
 * The kit's base design: shadcn/ui's tokens and components on Tailwind v4, Starlight's tokens
 * derived from them, Starlight's header, search, theme picker, sidebar, pagination and landing
 * page in shadcn/ui's styles. React components render to static HTML. A site design that only
 * changes the theme is `export default baseDesign({ tokens: <its theme.css> })`.
 */
export function baseDesign(options: BaseDesignOptions = {}): StarlightPlugin {
  const file = (name: string) => join(designDir, name);
  return {
    name: "@statewalker/site-astro/design-base",
    hooks: {
      "config:setup"({ config, updateConfig, addIntegration }) {
        // Only components: the cells' compiled modules (`.md.js`) keep their lines as written,
        // which their errors' positions depend on.
        addIntegration(react({ include: [/\.[jt]sx$/] }));
        addIntegration(tailwind());
        updateConfig({
          customCss: [
            ...(config.customCss ?? []),
            file("tailwind.css"),
            options.tokens ? resolve(options.tokens) : file("tokens.css"),
            file("starlight.css"),
          ],
          components: {
            ThemeProvider: file("components/ThemeProvider.astro"),
            Pagination: file("components/Pagination.astro"),
            Hero: file("components/Hero.astro"),
            ...config.components,
          },
        });
      },
    },
  };
}

/** Loads a design's Starlight plugin. */
export async function loadDesign(design: ResolvedDesign): Promise<StarlightPlugin> {
  if (design.path === BASE_DESIGN) return baseDesign();
  resolveKitFromSite();
  const mod = (await import(pathToFileURL(design.path).href)) as DesignModule;
  const plugin = typeof mod.default === "function" ? mod.default() : mod.default;
  if (!plugin?.name || !plugin.hooks)
    throw new Error(`design ${design.path}: its default export is not a Starlight plugin`);
  return plugin;
}
