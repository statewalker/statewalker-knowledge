// The site kit's default theme as React components, rendered to static HTML at build time with
// react-dom/server `renderToString`. The page's body (prose and cell roots) arrives as HTML.
import type { ReactNode } from "react";
import { TagChips } from "./tags.tsx";

export interface NavItem {
  title: string;
  href?: string;
  children?: NavItem[];
}

export interface LayoutProps {
  page: {
    title: string;
    description?: string;
    /** The page's tags: `article:tag` metas and chips linking to the tag pages. */
    tags?: string[];
    slug: string;
    /** The page's source file; generated pages (tag pages) have none. */
    source?: string;
  };
  nav: NavItem[];
  site: {
    title: string;
    description?: string;
    url?: string;
    lang: string;
    commit?: string;
    repo: string;
    /** A preview build: `noindex` for robots, and a visible marker. */
    preview?: boolean;
    /** Absolute URL of the site's social card (Open Graph and Twitter image). */
    ogImage?: string;
    /** The privacy page the footer links: what is measured and why. */
    privacy?: string;
    /**
     * The Umami statistics script (left out of preview builds): its URL, the site's website id and
     * the host names it counts (`data-domains`).
     */
    statistics?: { src: string; websiteId: string; domains?: string };
  };
  /** Body HTML: prose and cell roots. */
  html: string;
  /**
   * Hashed asset URLs: the stylesheet, the theme's script (`client/site`: snippet copy, statistics
   * events) and the page's own script (its cells, the tag filter).
   */
  assets: { css: string; site?: string; script?: string };
  /** Rendered after the body HTML: generated pages (tag pages) put their content here. */
  children?: ReactNode;
}

const linkClass = (active: boolean) =>
  `block rounded px-2 py-1 hover:bg-muted${active ? " bg-muted font-medium text-primary" : ""}`;

function Nav({ nav, path }: { nav: NavItem[]; path: string }) {
  return (
    <nav className="text-sm md:sticky md:top-20 md:self-start" aria-label="Site">
      <ul className="space-y-1">
        {nav.map((item) =>
          item.children ? (
            <li key={item.title} className="pt-3">
              <span className="px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {item.title}
              </span>
              <ul className="mt-1 space-y-1">
                {item.children.map((c) => (
                  <li key={c.href}>
                    <a href={c.href} className={linkClass(c.href === path)}>
                      {c.title}
                    </a>
                  </li>
                ))}
              </ul>
            </li>
          ) : (
            <li key={item.href}>
              <a href={item.href} className={linkClass(item.href === path)}>
                {item.title}
              </a>
            </li>
          ),
        )}
      </ul>
    </nav>
  );
}

/** The theme's one inline script: follows the visitor's colour scheme before the first paint. */
export const COLOR_SCHEME_SCRIPT =
  'document.documentElement.classList.toggle("dark", matchMedia("(prefers-color-scheme: dark)").matches);';

export function Layout({ page, nav, site, html, assets, children }: LayoutProps): ReactNode {
  const tags = page.tags ?? [];
  const path = `/${page.slug}${page.slug ? "/" : ""}`;
  const canonical = site.url ? new URL(path, site.url).href : undefined;
  const fullTitle = page.slug ? `${page.title} · ${site.title}` : site.title;
  const description = page.description ?? site.description;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: page.title,
    description,
    url: canonical,
    image: site.ogImage,
    inLanguage: site.lang,
    isPartOf: { "@type": "WebSite", name: site.title, url: site.url },
  };
  return (
    <html lang={site.lang}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{fullTitle}</title>
        {description && <meta name="description" content={description} />}
        {canonical && <link rel="canonical" href={canonical} />}
        {site.preview && <meta name="robots" content="noindex, nofollow" />}
        <meta property="og:type" content="article" />
        <meta property="og:title" content={fullTitle} />
        {description && <meta property="og:description" content={description} />}
        {canonical && <meta property="og:url" content={canonical} />}
        <meta property="og:site_name" content={site.title} />
        {site.ogImage && <meta property="og:image" content={site.ogImage} />}
        {tags.map((t) => (
          <meta key={t} property="article:tag" content={t} />
        ))}
        <meta name="twitter:card" content={site.ogImage ? "summary_large_image" : "summary"} />
        <meta name="twitter:title" content={fullTitle} />
        {description && <meta name="twitter:description" content={description} />}
        {site.ogImage && <meta name="twitter:image" content={site.ogImage} />}
        <script
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON with `<` escaped, so it cannot close the script
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
        />
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant script, no input; the CSP allows it by its hash
          dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_SCRIPT }}
        />
        <link rel="stylesheet" href={assets.css} />
        {site.statistics && (
          <script
            defer
            src={site.statistics.src}
            data-website-id={site.statistics.websiteId}
            data-domains={site.statistics.domains}
          />
        )}
        {assets.script && <script type="module" src={assets.script} />}
        {assets.site && <script type="module" src={assets.site} />}
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <header className="sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
            <a href="/" className="font-semibold tracking-tight">
              {site.title}
            </a>
            {site.preview && (
              <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                preview
              </span>
            )}
            <span className="ml-auto hidden text-sm text-muted-foreground sm:block">
              {site.description}
            </span>
          </div>
        </header>
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 md:grid-cols-[14rem_1fr]">
          <Nav nav={nav} path={path} />
          <main className="notebook min-w-0">
            {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the generator's page HTML (prose and cell roots) */}
            <div dangerouslySetInnerHTML={{ __html: html }} />
            {children}
            <TagChips tags={tags} />
            <footer className="mt-12 border-t border-border pt-4 text-xs text-muted-foreground">
              {page.source && (
                <>
                  Source: <code>{page.source}</code>
                </>
              )}
              {site.commit && (
                <>
                  {page.source ? " · " : ""}built from <code>{site.commit.slice(0, 7)}</code>
                </>
              )}
              {site.privacy && (
                <>
                  {page.source || site.commit ? " · " : ""}
                  <a href={site.privacy} className="underline hover:text-foreground">
                    Privacy
                  </a>
                </>
              )}
            </footer>
          </main>
        </div>
      </body>
    </html>
  );
}
