// The blog option (statewalker-root#579): `site.json` `blog` adds starlight-blog. Posts stay
// plain Markdown in `content/<prefix>/`; the kit keeps its own `MarkdownContent` (it boots the
// cells) and renders starlight-blog's post parts inside it on a post.
import type { StarlightPlugin } from "@astrojs/starlight/types";
import type { AstroIntegration } from "astro";
import starlightBlog from "starlight-blog";
import type { BlogConfig } from "./site-config.ts";

/** The blog's prefix: where it lives in the site. */
export const blogPrefix = (blog: BlogConfig) => blog.prefix ?? "blog";

/** starlight-blog with the site's settings. */
export function blogPlugin(blog: BlogConfig): StarlightPlugin {
  return starlightBlog({
    prefix: blogPrefix(blog),
    ...(blog.title ? { title: blog.title } : {}),
    ...(blog.authors ? { authors: blog.authors } : {}),
    ...(blog.postCount ? { postCount: blog.postCount } : {}),
    ...(blog.recentPostCount ? { recentPostCount: blog.recentPostCount } : {}),
  });
}

export { isBlogId, isBlogPostId, withoutLocale } from "./blog-page.ts";

/** The line of starlight-blog 0.31 that picks the posts out of the `docs` collection. */
const POSTS_BY_FILE = 'const fileRelativePath = entry.filePath?.replace(contentRelativePath, "");';

/**
 * starlight-blog finds posts by their file's path under `src/content/docs/`; a site's pages come
 * from the site folder, so the kit has it read the page's id instead (the same path, without the
 * extension: a post `blog/a.md` is `blog/a`, under the prefix; the blog's own `blog/index.md` is
 * `blog`, which is not). A starlight-blog whose code no longer has the line fails the build.
 */
export function blogPostsById(): AstroIntegration {
  return {
    name: "@statewalker/site-astro/blog-posts",
    hooks: {
      "astro:config:setup"({ updateConfig }) {
        updateConfig({
          vite: {
            plugins: [
              {
                name: "@statewalker/site-astro/blog-posts",
                enforce: "pre",
                transform(code: string, id: string) {
                  if (!/[\\/]starlight-blog[\\/]dist[\\/]libs[\\/]content\.js$/.test(id)) return;
                  if (!code.includes(POSTS_BY_FILE))
                    throw new Error(
                      "starlight-blog changed how it finds posts: update the kit's blog.ts (blogPostsById)",
                    );
                  return code.replace(POSTS_BY_FILE, "const fileRelativePath = entry.id;");
                },
              },
            ],
          },
        });
      },
    },
  };
}
