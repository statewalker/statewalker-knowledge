import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "astro/zod";

/** A sidebar badge. Neutral: the design styles it. */
const badge = z
  .object({
    text: z.string().min(1),
    variant: z.enum(["note", "tip", "caution", "danger", "success", "default"]).optional(),
  })
  .strict();

/** A page of the site: `page` is its path in `content/` without the extension ("" is home). */
const pageItem = z
  .object({ page: z.string(), label: z.string().optional(), badge: badge.optional() })
  .strict();
/** A link outside the site, or to an absolute path on it. */
const linkItem = z
  .object({ link: z.string().min(1), label: z.string().min(1), badge: badge.optional() })
  .strict();
/** Every page of a `content/` folder, in file order. */
const dirItem = z
  .object({ dir: z.string().min(1), label: z.string().min(1), collapsed: z.boolean().optional() })
  .strict();

/** The entries a page generator returned under this key (`generators`), in its place. */
const generatedItem = z.object({ generated: z.string().min(1) }).strict();

export type NavBadge = z.infer<typeof badge>;
export type NavItem =
  | z.infer<typeof pageItem>
  | z.infer<typeof linkItem>
  | z.infer<typeof dirItem>
  | z.infer<typeof generatedItem>
  | { label: string; items: NavItem[]; collapsed?: boolean };

const navItem: z.ZodType<NavItem> = z.lazy(() =>
  z.union([
    pageItem,
    linkItem,
    dirItem,
    generatedItem,
    z
      .object({
        label: z.string().min(1),
        items: z.array(navItem),
        collapsed: z.boolean().optional(),
      })
      .strict(),
  ]),
);

/** A folder of Markdown elsewhere in the repository, served under `prefix`. */
const source = z
  .object({
    /** The folder, relative to the repository root. */
    base: z.string().min(1),
    /** Which files, a glob inside `base` (`**\/*.md`). */
    pattern: z.string().min(1),
    /** The pages' path prefix (`docs`), "" for the site's root. */
    prefix: z.string(),
  })
  .strict();

/** A redirect's target: a site path or URL, with a 301 by default. */
const redirectTarget = z.union([
  z.string().min(1),
  z
    .object({
      to: z.string().min(1),
      status: z.union([
        z.literal(301),
        z.literal(302),
        z.literal(303),
        z.literal(307),
        z.literal(308),
      ]),
    })
    .strict(),
]);

/** The CSP directives a site may add sources to (see `standard.ts`). */
export const CSP_DIRECTIVES = [
  "script-src",
  "style-src",
  "img-src",
  "font-src",
  "connect-src",
  "media-src",
  "worker-src",
  "frame-src",
  "manifest-src",
] as const;

/**
 * A source a site may add: one https or wss host, with an optional port and path, never a
 * wildcard. Keywords (`'unsafe-inline'`, nonces), schemes (`https:`, `data:`) and `*` would undo
 * what the policy is for.
 */
const HOST_SOURCE = /^(https|wss):\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/[^\s;,*'"]*)?$/i;
const cspSource = z
  .string()
  .regex(HOST_SOURCE, "expected an https:// or wss:// host, without a wildcard");
/**
 * Scripts may also come from `blob:` URLs: modules the site's own code builds and imports (a
 * runtime loading a project's files). Only the page's own scripts can make one.
 */
const scriptSource = z
  .string()
  .refine(
    (source) => source === "blob:" || HOST_SOURCE.test(source),
    "expected blob:, or an https:// or wss:// host without a wildcard",
  );

/** Headers the kit sets on every path (standard.ts): a site changes them through `csp`, never `headers`. */
export const KIT_HEADERS = [
  "content-security-policy",
  "content-security-policy-report-only",
  "x-robots-tag",
  "x-content-type-options",
  "referrer-policy",
  "cross-origin-opener-policy",
  "permissions-policy",
] as const;
const headerName = z
  .string()
  .regex(/^[\w-]+$/, "expected a header name")
  .refine(
    (name) => !(KIT_HEADERS as readonly string[]).includes(name.toLowerCase()),
    "the kit sets this header (use site.json csp for the Content Security Policy)",
  );

const locale = z.object({ label: z.string().min(1), lang: z.string().optional() }).strict();

/** A blog author (starlight-blog's author fields). */
const blogAuthor = z
  .object({
    name: z.string().min(1),
    title: z.string().optional(),
    picture: z.string().optional(),
    url: z.url().optional(),
  })
  .strict();

/**
 * The blog (starlight-blog): every page under `content/<prefix>/` is a post, and needs a `date`
 * (the folder's `index` page excepted).
 */
const blog = z
  .object({
    /** Where the blog lives in the site (default `blog`). */
    prefix: z
      .string()
      // Lower case: page ids are (pages.ts), and posts are found by id.
      .regex(
        /^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/,
        "expected a lower-case site path without slashes around it, such as blog",
      )
      .optional(),
    /** The blog's title, or one per language (default `Blog`). */
    title: z.union([z.string().min(1), z.record(z.string(), z.string().min(1))]).optional(),
    /** Authors posts name by key (`authors: ada`). */
    authors: z.record(z.string().min(1), blogAuthor).optional(),
    /** Posts per page of the post list (default 5). */
    postCount: z.int().min(1).optional(),
    /** Recent posts in the blog's sidebar (default 10). */
    recentPostCount: z.int().min(1).optional(),
  })
  .strict();

export type BlogConfig = z.infer<typeof blog>;

/** A link of an `llms.txt` section: a site path or a URL, with its name and what it holds. */
const llmsLink = z
  .object({
    link: z.string().min(1),
    label: z.string().min(1),
    description: z.string().min(1).optional(),
  })
  .strict();

/**
 * `llms.txt` and `llms-full.txt` (llmstxt.org): `false` writes neither; `sections` adds sections
 * of links to `llms.txt` after the navigation's.
 */
const llms = z.union([
  z.literal(false),
  z
    .object({
      sections: z
        .array(z.object({ title: z.string().min(1), links: z.array(llmsLink).min(1) }).strict())
        .optional(),
    })
    .strict(),
]);

export type LlmsConfig = z.infer<typeof llms>;

/** The files the kit writes for agents (llms.ts), unless `site.json` says `llms: false`. */
export const LLMS_FILES = ["llms.txt", "llms-full.txt"] as const;

/**
 * `site.json`: what a site says about itself, the same whatever its design. Unknown fields are
 * refused, so a typo fails the build instead of being ignored.
 */
export const siteConfigSchema = z
  .object({
    title: z.string().min(1),
    description: z.string().optional(),
    /** The site's public URL (canonical links, sitemap). */
    url: z.url().optional(),
    /** `owner/name` on GitHub: the header's repository link and the pages' edit links. */
    repo: z
      .string()
      .regex(/^[\w.-]+\/[\w.-]+$/, "expected owner/name")
      .optional(),
    /** The branch edit links open (default `main`). */
    branch: z.string().min(1).optional(),
    /** The site folder's path in the repository, for edit links (default `site`). */
    sitePath: z.string().min(1).optional(),
    nav: z.array(navItem).default([]),
    /** Starlight's locales: `root` is the default language, kept at the root of `content/`. */
    locales: z.record(z.string(), locale).optional(),
    defaultLocale: z.string().optional(),
    /**
     * The repository the site documents, relative to the site folder (default `..`, the site
     * folder being `<repository>/site`): `files` and `sources` are read from it.
     */
    repoRoot: z.string().min(1).optional(),
    /** Repository files rendered in place: path in the repository → page path ("" is home). */
    files: z.record(z.string().min(1), z.string()).optional(),
    /** Folders of repository Markdown rendered in place. */
    sources: z.array(source).optional(),
    /**
     * Page generators: modules, relative to the site folder, whose default export writes pages,
     * data and served files before the build and returns `{ pages, nav }`.
     */
    generators: z.array(z.string().min(1)).optional(),
    /**
     * Module aliases for the cells: a specifier (`cloudflare:workers`) → a module relative to the
     * site folder, for code that imports a runtime's module by a name no package has.
     */
    aliases: z
      .record(
        z.string().min(1),
        z.string().regex(/^[^/\\]/, "expected a path relative to the site folder"),
      )
      .optional(),
    /** The site's design, a folder or module relative to the site folder (default `design`). */
    design: z.string().min(1).optional(),
    /**
     * A module relative to the site folder whose default export `sw-site check` calls on every
     * page once its cells ran (the page's own actions, such as Run buttons); a throw fails it.
     */
    check: z.string().min(1).optional(),
    /** Redirects from site paths (`/old/`, `/old/*`), written to `_redirects`. */
    redirects: z
      .record(z.string().regex(/^\/\S*$/, "expected a site path starting with /"), redirectTarget)
      .optional(),
    /** Headers by path pattern (`/*`, `/docs/*`), written to `_headers` after the kit's own. */
    headers: z
      .record(
        z.string().regex(/^\/\S*$/, "expected a site path starting with /"),
        z.record(headerName, z.string().regex(/^[^\r\n]*$/, "expected one line")),
      )
      .optional(),
    /** Sources added to the Content Security Policy, by directive. */
    csp: z
      .object(
        Object.fromEntries(
          CSP_DIRECTIVES.map((name) => [
            name,
            z.array(name === "script-src" ? scriptSource : cspSource).optional(),
          ]),
        ) as Record<(typeof CSP_DIRECTIVES)[number], z.ZodOptional<z.ZodArray<z.ZodString>>>,
      )
      .strict()
      .optional(),
    /** The site's social card: a file in `public/` (`card.png`) or an absolute URL. */
    image: z.string().min(1).optional(),
    /** Cookieless statistics from Umami: the site's website id; `src`, the script's URL. */
    analytics: z
      .object({
        websiteId: z.string().min(1),
        src: z.url({ protocol: /^https$/ }).optional(),
      })
      .strict()
      .optional(),
    /** The privacy page every footer links to: a URL or a site path. Required with `analytics`. */
    privacy: z.string().min(1).optional(),
    /** A blog: a post list, tags, authors and an RSS feed over the posts in `content/<prefix>/`. */
    blog: blog.optional(),
    /** `llms.txt` and `llms-full.txt`: written unless `false`; `sections` adds to `llms.txt`. */
    llms: llms.optional(),
  })
  .strict()
  .superRefine((site, ctx) => {
    if (site.analytics && !site.privacy)
      ctx.addIssue({
        code: "custom",
        path: ["privacy"],
        message: "required with analytics: the page that says what is measured",
      });
    if (site.defaultLocale !== undefined && !site.locales?.[site.defaultLocale])
      ctx.addIssue({
        code: "custom",
        path: ["defaultLocale"],
        message: `"${site.defaultLocale}" is not one of locales`,
      });
  });

export type SiteConfig = z.infer<typeof siteConfigSchema>;

/** `site.json` refused: `issues` name each field as a path (`nav[2].page`). */
export class SiteConfigError extends Error {
  constructor(
    readonly file: string,
    readonly issues: { path: string; message: string }[],
  ) {
    super(`${file}:\n${issues.map((i) => `  ${i.path || "(root)"}: ${i.message}`).join("\n")}`);
    this.name = "SiteConfigError";
  }
}

const fieldPath = (path: PropertyKey[]) =>
  path.reduce<string>(
    (s, k) => (typeof k === "number" ? `${s}[${k}]` : s ? `${s}.${String(k)}` : String(k)),
    "",
  );

type Issue = { path: PropertyKey[]; message: string; code?: string; errors?: Issue[][] };

/**
 * A nav item that matches no shape fails as a whole union. Report the shape it came closest to:
 * the branch whose issues reach deepest, so `nav[1].items[1]` is named rather than `nav[1]`.
 */
function flatten(issue: Issue, prefix: PropertyKey[] = []): Issue[] {
  const path = [...prefix, ...issue.path];
  if (issue.code !== "invalid_union" || !issue.errors?.length) return [{ ...issue, path }];
  const depth = (issues: Issue[]) =>
    Math.max(...issues.flatMap((i) => flatten(i).map((f) => f.path.length)));
  const best = [...issue.errors].sort((a, b) => depth(b) - depth(a))[0] ?? [];
  if (depth(best) === 0) return [{ ...issue, path }];
  return best.flatMap((i) => flatten(i, path));
}

/** Checks a parsed `site.json`. */
export function parseSiteConfig(value: unknown, file = "site.json"): SiteConfig {
  const result = siteConfigSchema.safeParse(value);
  if (result.success) return result.data;
  throw new SiteConfigError(
    file,
    result.error.issues
      .flatMap((i) => flatten(i as Issue))
      .map((i) => ({ path: fieldPath(i.path), message: i.message })),
  );
}

/** Checks the sidebar entries a generator returned under each of its keys. */
export function parseGeneratedNav(value: unknown, file: string): Record<string, NavItem[]> {
  const result = z.record(z.string(), z.array(navItem)).safeParse(value ?? {});
  if (result.success) return result.data;
  throw new SiteConfigError(
    file,
    result.error.issues
      .flatMap((i) => flatten(i as Issue, ["nav"]))
      .map((i) => ({ path: fieldPath(i.path), message: i.message })),
  );
}

/** Reads and checks `<siteDir>/site.json`. */
export function readSiteConfig(siteDir: string): SiteConfig {
  const file = join(siteDir, "site.json");
  if (!existsSync(file)) throw new SiteConfigError(file, [{ path: "", message: "file not found" }]);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new SiteConfigError(file, [{ path: "", message: (error as Error).message }]);
  }
  return parseSiteConfig(value, file);
}
