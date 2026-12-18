import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { StarlightPlugin, StarlightUserConfig } from "@astrojs/starlight/types";
import { pageId } from "./pages.ts";
import type { NavItem, SiteConfig } from "./site-config.ts";
import { standardHead } from "./standard.ts";
import { TABLE_FIT_SCRIPT } from "./tables.ts";

type SidebarItem = NonNullable<StarlightUserConfig["sidebar"]>[number];

/**
 * The pages of `<content>/<dir>` as sidebar items: `index`/`README` first, then files and
 * folders by name, a folder as a group named after it. Starlight's own `autogenerate` matches
 * pages by their path under `src/content/docs`, which a site folder's pages are not under.
 */
export function dirItems(contentDir: string, dir: string): SidebarItem[] {
  const root = join(contentDir, dir);
  if (!existsSync(root)) throw new Error(`site.json nav: no folder content/${dir}`);
  const names = readdirSync(root)
    .filter((n) => !n.startsWith("_") && !n.startsWith("."))
    .sort((a, b) => {
      const first = (n: string) => (/^(index|readme)\.mdx?$/i.test(n) ? 0 : 1);
      return first(a) - first(b) || (a < b ? -1 : a > b ? 1 : 0);
    });
  return names.flatMap((name): SidebarItem[] => {
    const rel = `${dir.replace(/\/+$/, "")}/${name}`;
    if (statSync(join(contentDir, rel)).isDirectory()) {
      const items = dirItems(contentDir, rel);
      return items.length ? [{ label: name, collapsed: true, items }] : [];
    }
    return /\.mdx?$/i.test(name) ? [{ slug: pageId(rel) }] : [];
  });
}

function sidebarItem(n: NavItem, contentDir: string): SidebarItem {
  if ("items" in n)
    return {
      label: n.label,
      collapsed: n.collapsed,
      items: n.items.map((i) => sidebarItem(i, contentDir)),
    };
  if ("generated" in n) throw new Error(`site.json nav: no generator returned "${n.generated}"`);
  if ("dir" in n)
    return { label: n.label, collapsed: n.collapsed, items: dirItems(contentDir, n.dir) };
  const badge = n.badge ? { badge: n.badge } : {};
  if ("link" in n) return { label: n.label, link: n.link, ...badge };
  const slug = n.page.replace(/^\/+|\/+$/g, "");
  if (!slug) return { label: n.label ?? "Home", link: "/", ...badge };
  return n.label ? { label: n.label, slug, ...badge } : { slug, ...badge };
}

/** Where a page of `content/` is edited on GitHub: `<base><path in content/>`. */
export function editBaseUrl(site: SiteConfig): string {
  const sitePath = (site.sitePath ?? "site").replace(/^\/+|\/+$/g, "");
  return `https://github.com/${site.repo}/edit/${site.branch ?? "main"}/${sitePath ? `${sitePath}/` : ""}content/`;
}

/** The Starlight options that come from the site's content, never from its design. */
export function starlightOptions(
  site: SiteConfig,
  contentDir: string,
  { preview = false }: { preview?: boolean } = {},
): StarlightUserConfig {
  return {
    title: site.title,
    description: site.description,
    head: [...standardHead(site, preview), { tag: "script", content: TABLE_FIT_SCRIPT }],
    ...(site.repo
      ? {
          social: [{ icon: "github", label: "GitHub", href: `https://github.com/${site.repo}` }],
          // Starlight resolves the page's path from the kit's root, outside the site: the
          // page's real link is set per page by the route middleware (`editBaseUrl`).
          editLink: { baseUrl: editBaseUrl(site) },
        }
      : {}),
    sidebar: site.nav.map((n) => sidebarItem(n, contentDir)),
    ...(site.locales ? { locales: site.locales, defaultLocale: site.defaultLocale ?? "root" } : {}),
  };
}

/**
 * Components the kit keeps for itself: a design may override any other. `MarkdownContent` will
 * boot the page's cells (statewalker-root#566).
 */
export const RESERVED_COMPONENTS = ["MarkdownContent"] as const;

/** Refuses a design that overrides a reserved component. Runs after the design's plugin. */
export function designContractPlugin(designName: string): StarlightPlugin {
  return {
    name: "@statewalker/site-astro/design-contract",
    hooks: {
      "config:setup"({ config }) {
        for (const name of RESERVED_COMPONENTS)
          if (config.components?.[name])
            throw new Error(
              `design ${designName} overrides ${name}, which the site kit reserves for itself`,
            );
      },
    },
  };
}

/**
 * Behaviour every site gets, whatever its design: per-page edit links and `kind: landing` (the
 * route middleware), and the cells (the reserved `MarkdownContent` that boots them, their CSS).
 * Runs after the design's plugin and its contract check.
 */
export function contentPlugin(options: {
  landingEntrypoint: string;
  seoEntrypoint: string;
  markdownContent: string;
  footer: string;
  css: string[];
}): StarlightPlugin {
  return {
    name: "@statewalker/site-astro/content",
    hooks: {
      "config:setup"({ addRouteMiddleware, updateConfig, config }) {
        addRouteMiddleware({ entrypoint: options.landingEntrypoint, order: "pre" });
        addRouteMiddleware({ entrypoint: options.seoEntrypoint });
        updateConfig({
          components: {
            // A design's own footer renders the privacy link itself.
            Footer: options.footer,
            ...config.components,
            MarkdownContent: options.markdownContent,
          },
          customCss: [...options.css, ...(config.customCss ?? [])],
        });
      },
    },
  };
}
