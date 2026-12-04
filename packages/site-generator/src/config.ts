import type { DemoDeclaration } from "@statewalker/site-generator-demos";

/**
 * The one description of a site: `site/site.config.ts` default-exports `defineSite({...})`.
 * Paths are relative to the project root (the folder that holds `site/`), except where noted.
 */
export interface NavEntry {
  /** Page slug (`guide/live-cells`) or a group with children. */
  page?: string;
  title?: string;
  children?: NavEntry[];
}

export interface SiteConfig {
  title: string;
  description?: string;
  /** Public origin, used for canonical URLs, the sitemap and Open Graph tags. */
  url?: string;
  lang?: string;
  /** Theme package name; the generator resolves it. Default: `@statewalker/site-theme`. */
  theme?: string;
  /**
   * The preset the site follows, by package name (`@statewalker/site-preset`): its rules join the
   * checks, its tokens load before `themeOverride`, and it may rewrite the pages (root-term links).
   */
  preset?: string;
  /** A CSS file, relative to `site/`, loaded after the theme: the local theme override. */
  themeOverride?: string;
  /** Explicit table of contents; pages it doesn't list follow in folder order. */
  nav?: NavEntry[];
  /** Project packages cells and components may import, mapped to their source entry. */
  packages?: Record<string, string>;
  /**
   * Packages given an API reference, generated from their exported types: npm name -> package
   * folder (relative to the project root). The README is the reference's first page.
   */
  api?: Record<string, string>;
  /**
   * Where a relative link to a repository file that is not a page points: the repository's file
   * browser at the built ref, without a trailing slash
   * (`https://github.com/statewalker/cellb.dev/blob/main`); the path is appended.
   */
  repository?: string;
  /** Repository files rendered as pages: file path -> slug. Relative links between them work. */
  repoFiles?: Record<string, string>;
  /** Old URL -> new URL, emitted as `_redirects`. */
  redirects?: Record<string, string>;
  /** Extra response headers, emitted as `_headers` for every path. */
  headers?: Record<string, string>;
  /**
   * The tag vocabulary: a page's front-matter `tags` must come from it. A list of names, or a map
   * of name to description (the statewalker preset asks for descriptions).
   */
  tags?: string[] | Record<string, string>;
  /** The site's social card (Open Graph and Twitter image), relative to `site/`. */
  ogImage?: string;
  /**
   * CSP extension: sources added to the strict default, per directive
   * (`{ "frame-src": ["https://demo.example.com"] }`). A directive the default lacks starts from
   * the sources its CSP fallback gives (`script-src-elem` from `script-src`…), so it only adds.
   */
  csp?: Record<string, string[]>;
  /**
   * The project's demos: apps built from the project and published each on an origin of its own
   * by the Node-only demos runner (`site-generator demos`, `@statewalker/site-generator-demos`):
   * build, outputs, test, headers and non-secret env. The site's `demos/` page lists the ones
   * whose last run passed.
   */
  demos?: DemoConfig[];
  /** Visitor statistics script (omitted from preview builds). */
  analytics?: { provider: "umami"; src: string; websiteId: string };
  /**
   * The privacy page every footer links (an absolute URL or a path): what is measured and why. A
   * build with statistics needs one.
   */
  privacy?: string;
}

/** A demo as `site.config.ts` declares it (see `@statewalker/site-generator-demos`). */
export type DemoConfig = DemoDeclaration;

export function defineSite(config: SiteConfig): SiteConfig {
  return config;
}
