import type { StarlightPlugin, StarlightUserConfig } from "@astrojs/starlight/types";
import { siteMarkdown } from "./markdown.ts";

/** A sidebar badge, neutral: designs style it. */
type NavBadge = {
  text: string;
  variant?: "note" | "tip" | "caution" | "danger" | "success" | "default";
};
type NavItem =
  | { label: string | null; page: string; badge?: NavBadge }
  /** Replaced by the entries a generator returns under this key (site.json "generators"). */
  | { generated: string }
  | { label: string; dir: string; collapsed?: boolean }
  | { label: string; items: NavItem[]; collapsed?: boolean };

/** site.json: the content's own description of itself, the same for every design. */
export interface SiteManifest {
  title: string;
  description?: string;
  url: string;
  repo: string;
  subject: string;
  /** The repository checkout the site's `files` and `src="…"` fences are read from. */
  repoRoot?: string;
  nav: NavItem[];
  /** Markdown kept elsewhere in the repository, rendered in place: globbed folders… */
  sources?: { base: string; pattern: string; prefix: string }[];
  /** …or single files at fixed pages (`page` is the URL path, without slashes). */
  files?: { path: string; page: string }[];
  /** The design used when SITE_DESIGN is not set (a design is chosen, never content). */
  design?: string;
  /** A short label next to the site title (a version, a status). */
  badge?: string;
  /** Top-level links and footer columns: content; where they go is the design's choice. */
  header?: { label: string; link: string }[];
  footer?: { title: string; text?: string; links?: { label: string; link: string }[] }[];
  locales?: Record<string, { label: string; lang?: string }>;
  defaultLocale?: string;
  redirects?: Record<string, string>;
  /** Module aliases for the site's cells (e.g. "cloudflare:workers" → a local shim). */
  aliases?: Record<string, string>;
}

const pageLink = (page: string) => (page ? `/${page.replace(/^\/|\/$/g, "")}/` : "/");

function sidebarItem(n: NavItem): any {
  if ("items" in n)
    return { label: n.label, collapsed: n.collapsed, items: n.items.map(sidebarItem) };
  if ("dir" in n)
    return {
      label: n.label,
      collapsed: n.collapsed,
      items: [{ autogenerate: { directory: n.dir } }],
    };
  if ("generated" in n) throw new Error(`no generator returned nav entries for "${n.generated}"`);
  const badge = n.badge ? { badge: n.badge } : {};
  return n.page
    ? n.label
      ? { label: n.label, slug: n.page, ...badge }
      : { slug: n.page, ...badge }
    : { label: n.label ?? "Home", link: "/" };
}

/** Starlight options that come from content, never from a design. */
export function contentConfig(site: SiteManifest): StarlightUserConfig {
  return {
    title: site.title,
    description: site.description,
    social: [{ icon: "github", label: "GitHub", href: `https://github.com/${site.repo}` }],
    editLink: { baseUrl: `https://github.com/${site.repo}/edit/main/` },
    sidebar: site.nav.map(sidebarItem),
    ...(site.locales ? { locales: site.locales, defaultLocale: site.defaultLocale ?? "root" } : {}),
  };
}

/** Behaviour every design gets: neutral front matter mapped to Starlight routes, site Markdown rules. */
export function contentPlugin(site?: SiteManifest): StarlightPlugin {
  return {
    name: "@statewalker/site-base",
    hooks: {
      "config:setup"({ addRouteMiddleware, updateConfig, config, addIntegration }) {
        addRouteMiddleware({ entrypoint: "@statewalker/site-base/landing", order: "pre" });
        // Content features (live cells) hook into Markdown rendering, not into a design.
        updateConfig({
          components: {
            MarkdownContent: "@statewalker/observable-cells/MarkdownContent.astro",
            ...config.components,
          },
        });
        if (site) addIntegration(siteMarkdown(site));
      },
    },
  };
}

export { pageLink };
