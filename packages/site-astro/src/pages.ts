// Where a site's pages come from, and which file each page is. Four kinds of source, in order:
// the site's own `content/`, what the generators wrote, `sources` (folders of repository
// Markdown under a prefix) and `files` (single repository files at fixed pages). A page path
// that two files would take is refused, naming both.
import { existsSync, globSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { generatedDir, repoRootOf } from "./generators.ts";
import { type SiteConfig, SiteConfigError } from "./site-config.ts";

/** `guides/README.md` → `guides`, `Intro.md` → `intro`, `index.md` → `index`. */
export const pageId = (entry: string) =>
  entry
    .replace(/(^|\/)(README|index)\.mdx?$/i, "")
    .replace(/\.mdx?$/i, "")
    .toLowerCase() || "index";

/** A page path from `site.json` (`files`' values, `sources`' prefixes) as an id: "" is `index`. */
const idOfPath = (page: string) => page.replace(/^\/+|\/+$/g, "").toLowerCase() || "index";

/** The URL of a page id: `index` is `/`. */
export const pageUrl = (id: string) => (id === "index" ? "/" : `/${id}/`);

export interface PageSource {
  kind: "content" | "generated" | "source" | "file";
  /** The folder Astro's glob loader reads. */
  base: string;
  pattern: string;
  /** The page id of a file, from its path in `base`. */
  id: (entry: string) => string;
}

const NOT_DEPENDENCIES = (path: string) => /(^|[/\\])node_modules$/.test(path);

/** The sources of a site's pages, in the order their pages are listed. */
export function pageSources(siteDir: string, site: SiteConfig): PageSource[] {
  const repoRoot = repoRootOf(siteDir, site);
  return [
    { kind: "content", base: join(siteDir, "content"), pattern: "**/[^_]*.{md,mdx}", id: pageId },
    {
      kind: "generated",
      base: join(generatedDir(siteDir), "content"),
      pattern: "**/[^_]*.{md,mdx}",
      id: pageId,
    },
    ...(site.sources ?? []).map(
      (s): PageSource => ({
        kind: "source",
        base: resolve(repoRoot, s.base),
        pattern: s.pattern,
        id: (entry) => {
          const prefix = idOfPath(s.prefix);
          const id = pageId(entry);
          return prefix === "index" ? id : id === "index" ? prefix : `${prefix}/${id}`;
        },
      }),
    ),
    ...Object.entries(site.files ?? {}).map(([path, page]): PageSource => {
      const file = resolve(repoRoot, path);
      return {
        kind: "file",
        base: dirname(file),
        pattern: basename(file),
        id: () => idOfPath(page),
      };
    }),
  ];
}

export interface SitePage {
  id: string;
  file: string;
  source: PageSource;
}

/** Every page of the site by id. Throws when two files would be one page. */
export function sitePages(siteDir: string, site: SiteConfig): Map<string, SitePage> {
  const pages = new Map<string, SitePage>();
  const conflicts: { path: string; message: string }[] = [];
  for (const source of pageSources(siteDir, site)) {
    if (!existsSync(source.base)) {
      if (source.kind === "source" || source.kind === "file")
        conflicts.push({
          path: source.kind === "file" ? "files" : "sources",
          message: `${join(source.base, source.kind === "file" ? source.pattern : "")} not found`,
        });
      continue;
    }
    const entries = globSync(source.pattern, { cwd: source.base, exclude: NOT_DEPENDENCIES });
    for (const entry of entries.map((e) => e.split("\\").join("/")).sort()) {
      const id = source.id(entry);
      const file = join(source.base, entry);
      const other = pages.get(id);
      if (other && other.file !== file)
        conflicts.push({
          path: "",
          message: `page ${id} comes from both ${other.file} and ${file}`,
        });
      else pages.set(id, { id, file, source });
    }
  }
  if (conflicts.length) throw new SiteConfigError(join(siteDir, "site.json"), conflicts);
  return pages;
}
