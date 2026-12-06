// Which pages belong to a blog: shared by the kit's blog MarkdownContent and its SEO middleware.
// No imports: the component loads it from the kit's build (dist/blog-page.mjs).

/**
 * Whether a page id (locale removed) is a post: under the prefix, and neither a list page, a tag
 * page nor an author page (starlight-blog's `isAnyBlogPostPage`).
 */
export function isBlogPostId(prefix: string, id: string): boolean {
  if (!id.startsWith(`${prefix}/`)) return false;
  const rest = id.slice(prefix.length + 1);
  return rest !== "" && !/^(\d+\/?|tags\/.+|authors\/.+)$/.test(rest);
}

/** Whether a page id (locale removed) belongs to the blog: its list, a post, a tag or an author page. */
export const isBlogId = (prefix: string, id: string) =>
  id === prefix || id.startsWith(`${prefix}/`);

/** A route's page id without its locale. */
export const withoutLocale = (id: string, locale: string | undefined) =>
  locale && (id === locale || id.startsWith(`${locale}/`)) ? id.slice(locale.length + 1) : id;
