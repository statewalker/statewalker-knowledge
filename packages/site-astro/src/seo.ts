import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import { isBlogId, withoutLocale } from "./blog-page.ts";

/**
 * Per page, the head tags of the site standard (statewalker-root#490) that Starlight does not
 * write: JSON-LD (a `TechArticle` in its `WebSite`; the home page is the `WebSite`) and one
 * `article:tag` per front-matter tag. Starlight writes the title, description, canonical link,
 * Open Graph and Twitter tags; standard.ts the tags every page shares.
 */
export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const data = route.entry.data as typeof route.entry.data & { tags?: string[] };
  const tags: string[] = data.tags ?? [];
  const site = context.site;
  // starlight-blog writes the blog's own structured data (Blog, BlogPosting) when the site has a
  // URL: one JSON-LD block per page.
  const blog = process.env.SITE_BLOG_PREFIX;
  const blogPage = Boolean(site && blog && isBlogId(blog, withoutLocale(route.id, route.locale)));
  const url = site ? new URL(context.url.pathname, site).href : undefined;
  const description = data.description ?? (process.env.SITE_DESCRIPTION || undefined);
  const image = process.env.SITE_IMAGE || undefined;
  const website = {
    "@type": "WebSite",
    name: route.siteTitle,
    ...(site ? { url: new URL(route.siteTitleHref, site).href } : {}),
  };
  const home = route.id === "" || route.id === route.locale;
  const ld = home
    ? {
        "@context": "https://schema.org",
        ...website,
        ...(description ? { description } : {}),
        inLanguage: route.lang,
      }
    : {
        "@context": "https://schema.org",
        "@type": "TechArticle",
        headline: data.title,
        ...(description ? { description } : {}),
        ...(url ? { url } : {}),
        inLanguage: route.lang,
        ...(tags.length ? { keywords: tags } : {}),
        ...(image ? { image } : {}),
        isPartOf: website,
      };
  route.head.push(
    ...tags.map((tag) => ({
      tag: "meta" as const,
      attrs: { property: "article:tag", content: tag },
    })),
  );
  if (!blogPage)
    route.head.push({
      tag: "script",
      attrs: { type: "application/ld+json" },
      // `<` escaped: the JSON cannot close the script element.
      content: JSON.stringify(ld).replace(/</g, "\\u003c"),
    });
});
