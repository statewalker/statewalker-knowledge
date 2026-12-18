import { existsSync, readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { docsSchema, i18nSchema } from "@astrojs/starlight/schema";
import { glob, type Loader, type LoaderContext } from "astro/loaders";
import { z } from "astro/zod";
import { blogSchema } from "starlight-blog/schema";
import { pageSources, sitePages } from "./pages.ts";
import { readSiteConfig, type SiteConfig } from "./site-config.ts";

/** Front matter says what a page is, never how it looks. */
const neutralFields = {
  kind: z.enum(["page", "landing"]).default("page"),
  tagline: z.string().optional(),
  cta: z.object({ text: z.string(), link: z.string() }).optional(),
  links: z.array(z.object({ text: z.string(), link: z.string() })).optional(),
  tags: z.array(z.string()).optional(),
  /** What llms.txt says of the page instead of its description. */
  agentSummary: z.string().optional(),
};

/**
 * The pages' front matter: the kit's neutral fields, and with a blog (`site.json` `blog`)
 * starlight-blog's post fields too (`date`, `authors`, `excerpt`, `cover`, `featured`; `tags`
 * is the same list of strings in both).
 */
export const contentSchema = ({
  blog = false,
}: {
  blog?: boolean;
} = {}): ReturnType<typeof docsSchema> =>
  docsSchema({
    extend: blog ? (context) => blogSchema(context).extend(neutralFields) : z.object(neutralFields),
  });

export { pageId } from "./pages.ts";

/** Drops the first `<h1>` of rendered Markdown (with Starlight's anchor wrapper), and the heading's entry in its metadata. */
type Rendered = { html: string; metadata?: { headings?: { depth: number }[] } };
function withoutFirstH1(rendered: Rendered): Rendered {
  const headings = rendered.metadata?.headings;
  const at = headings?.findIndex((h) => h.depth === 1) ?? -1;
  return {
    ...rendered,
    // Starlight wraps a heading with its anchor link: the wrapper goes with it.
    html: rendered.html.replace(
      /<div class="sl-heading-wrapper level-h1">[\s\S]*?<\/div>\s*|<h1\b[\s\S]*?<\/h1>\s*/,
      "",
    ),
    ...(headings && at >= 0
      ? { metadata: { ...rendered.metadata, headings: headings.filter((_, i) => i !== at) } }
      : {}),
  };
}

/**
 * A site's pages from every source (`content/`, the generators' output, the repository's
 * `sources` and `files`; see `pages.ts`). A page without a `title` in its front matter takes its
 * first `# heading`, which then leaves the body (Starlight shows the title as the page's heading),
 * else its file name. Files starting with `_` are not pages.
 *
 * Each source is read by its own `glob()` loader. A glob loader deletes every store entry it did
 * not load itself, so each one sees a view of the store holding only its own pages.
 */
export function siteDocsLoader(siteDir: string, site: SiteConfig): Loader {
  return {
    name: "@statewalker/site-astro/content",
    async load(ctx) {
      const pages = sitePages(siteDir, site);
      // Pages whose title is their first heading: that heading leaves the rendered body.
      const titledByHeading = new Set<string>();
      for (const source of pageSources(siteDir, site)) {
        if (!existsSync(source.base)) continue;
        const own = (id: string) =>
          pages.get(id)?.source.base === source.base &&
          pages.get(id)?.source.pattern === source.pattern;
        const store = Object.create(ctx.store, {
          keys: { value: () => ctx.store.keys().filter(own) },
          set: {
            value: (entry: Parameters<typeof ctx.store.set>[0]) =>
              ctx.store.set(
                titledByHeading.has(entry.id) && entry.rendered
                  ? { ...entry, rendered: withoutFirstH1(entry.rendered as Rendered) as never }
                  : entry,
              ),
          },
        });
        const g = glob({
          base: source.base,
          pattern: source.pattern,
          generateId: ({ entry }) => source.id(entry),
        });
        await g.load({
          ...ctx,
          store,
          parseData: async (props) => {
            const data = props.data as Record<string, unknown>;
            if (!data.title) {
              const filePath = (props as { filePath?: string }).filePath;
              const body =
                (props as { body?: string }).body ??
                (filePath
                  ? await readFile(resolve(fileURLToPath(ctx.config.root), filePath), "utf8").catch(
                      () => "",
                    )
                  : "");
              const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.replace(/`/g, "").trim();
              if (heading) titledByHeading.add(props.id);
              data.title = heading ?? props.id.split("/").pop();
            }
            return ctx.parseData(props);
          },
        } as LoaderContext);
      }
    },
  };
}

/** `<site>/i18n/<lang>.json`: the site's UI strings, keyed by language only. */
export function siteStringsLoader(dir: string): Loader {
  return {
    name: "@statewalker/site-astro/i18n",
    async load({ store, parseData }) {
      store.clear();
      if (!existsSync(dir)) return;
      for (const f of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
        const id = f.slice(0, -".json".length);
        const data = JSON.parse(readFileSync(join(dir, f), "utf8"));
        store.set({ id, data: await parseData({ id, data }) });
      }
    },
  };
}

export { i18nSchema };

/**
 * The collections of the site named by `SITE_DIR` (the kit's `content.config.ts` calls this with
 * Astro's `defineCollection`): `docs` from `content/`, `i18n` from `i18n/` when present.
 */
export function siteCollections<T>(
  defineCollection: (c: { loader: Loader; schema: unknown }) => T,
) {
  const siteDir = process.env.SITE_DIR;
  if (!siteDir) throw new Error("SITE_DIR is not set: run the site through sw-site");
  const i18nDir = join(siteDir, "i18n");
  const site = readSiteConfig(siteDir);
  return {
    docs: defineCollection({
      loader: siteDocsLoader(siteDir, site),
      schema: contentSchema({ blog: Boolean(site.blog) }),
    }),
    ...(existsSync(i18nDir)
      ? { i18n: defineCollection({ loader: siteStringsLoader(i18nDir), schema: i18nSchema() }) }
      : {}),
  };
}
