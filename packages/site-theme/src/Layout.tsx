// The site kit's default theme as React components, rendered to static HTML at build time with
// react-dom/server `renderToString`. The page's body (prose and cell roots) arrives as HTML.
import type { ReactNode } from "react";

export interface NavItem {
  title: string;
  href?: string;
  children?: NavItem[];
}

export interface LayoutProps {
  page: { title: string; description?: string; slug: string; source: string };
  nav: NavItem[];
  site: {
    title: string;
    description?: string;
    url?: string;
    lang: string;
    commit?: string;
    repo: string;
  };
  /** Body HTML: prose and cell roots. */
  html: string;
  /** Hashed asset URLs. */
  assets: { css: string; script?: string };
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

export function Layout({ page, nav, site, html, assets }: LayoutProps): ReactNode {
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
        <meta property="og:type" content="article" />
        <meta property="og:title" content={fullTitle} />
        {description && <meta property="og:description" content={description} />}
        {canonical && <meta property="og:url" content={canonical} />}
        <meta property="og:site_name" content={site.title} />
        <meta name="twitter:card" content="summary" />
        <script
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON with `<` escaped, so it cannot close the script
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
        />
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant script, no input
          dangerouslySetInnerHTML={{
            __html:
              'document.documentElement.classList.toggle("dark", matchMedia("(prefers-color-scheme: dark)").matches);',
          }}
        />
        <link rel="stylesheet" href={assets.css} />
        {assets.script && <script type="module" src={assets.script} />}
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <header className="sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
            <a href="/" className="font-semibold tracking-tight">
              {site.title}
            </a>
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
            <footer className="mt-12 border-t border-border pt-4 text-xs text-muted-foreground">
              Source: <code>{page.source}</code>
              {site.commit && (
                <>
                  {" "}
                  · built from <code>{site.commit.slice(0, 7)}</code>
                </>
              )}
            </footer>
          </main>
        </div>
      </body>
    </html>
  );
}
