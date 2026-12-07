import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Loader, LoaderContext } from "astro/loaders";
import { glob } from "astro/loaders";

export interface RepoMarkdown {
  /** Folder holding the Markdown (absolute, or relative to the site). */
  base: string;
  /** Glob inside it, e.g. "*\/README.md". */
  pattern: string;
  /** URL prefix the pages get, e.g. "packages" ("" for the content root). */
  prefix: string;
}
export interface RepoFile {
  path: string;
  page: string;
}

/**
 * The docs collection from several places: the site's own content, Markdown folders elsewhere
 * in the repository, and single repository files at fixed pages, all rendered in place.
 * Astro's glob() removes every store entry it did not load itself, so each source gets a view
 * of the store holding only its own ids. A file without front matter takes its first heading
 * as its title.
 */
export function repoDocsLoader(
  contentDir: string,
  sources: RepoMarkdown[],
  files: RepoFile[] = [],
  repoRoot = "",
  generatedDir?: string,
): Loader {
  // Pages written by the site's generators (site.json "generators"), loaded like its own content.
  const generated = new Set<string>();
  if (generatedDir && existsSync(generatedDir))
    for (const f of readdirSync(generatedDir, { recursive: true }) as string[])
      if (/\.mdx?$/.test(f))
        generated.add(
          f
            .split("\\")
            .join("/")
            .replace(/\.mdx?$/i, "")
            .toLowerCase(),
        );
  type Src = {
    base: string;
    pattern: string;
    own: (id: string) => boolean;
    id: (entry: string) => string;
  };
  const fixed = new Set(files.map((f) => f.page));
  const prefixed = (id: string) => sources.some((s) => s.prefix && id.startsWith(`${s.prefix}/`));
  const slug = (entry: string) =>
    entry
      .replace(/(^|\/)(README|index)\.mdx?$/i, "")
      .replace(/\.mdx?$/i, "")
      .toLowerCase();
  const all: Src[] = [
    {
      base: contentDir,
      pattern: "**/[^_]*.{md,mdx}",
      own: (id) => !prefixed(id) && !fixed.has(id) && !generated.has(id),
      id: (e) => slug(e) || "index",
    },
    ...(generated.size
      ? [
          {
            base: generatedDir!,
            pattern: "**/*.{md,mdx}",
            own: (id: string) => generated.has(id),
            id: (e: string) => slug(e) || "index",
          },
        ]
      : []),
    ...sources.map((s) => ({
      base: s.base,
      pattern: s.pattern,
      own: (id: string) => id.startsWith(`${s.prefix}/`),
      id: (e: string) => [s.prefix, slug(e)].filter(Boolean).join("/"),
    })),
    ...files.map((f) => {
      const p = resolve(repoRoot, f.path);
      return {
        base: dirname(p),
        pattern: basename(p),
        own: (id: string) => id === f.page,
        id: () => f.page,
      };
    }),
  ];
  return {
    name: "statewalker-repo-docs-loader",
    async load(ctx) {
      for (const src of all) {
        const store = Object.create(ctx.store, {
          keys: { value: () => ctx.store.keys().filter(src.own) },
        });
        const g = glob({
          base: src.base,
          pattern: src.pattern,
          generateId: ({ entry }) => src.id(entry),
        });
        await g.load({
          ...ctx,
          store,
          parseData: async (props) => {
            const data = props.data as Record<string, unknown>;
            if (!data.title) {
              const fp = (props as { filePath?: string }).filePath;
              const body =
                (props as { body?: string }).body ??
                (fp
                  ? await readFile(resolve(fileURLToPath(ctx.config.root), fp), "utf8").catch(
                      () => "",
                    )
                  : "");
              data.title =
                /^#\s+(.+)$/m.exec(body)?.[1]?.replace(/`/g, "") ?? props.id.split("/").pop();
            }
            return ctx.parseData(props);
          },
        } as LoaderContext);
      }
    },
  };
}
