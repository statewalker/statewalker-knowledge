// API reference pages from TypeScript exports: a page generator for `site.json` `generators`.
// TypeDoc reads each package (statewalker-root subjects/sites/research/api-reference-generation.md),
// `@statewalker/site-api-reference` turns its JSON into pages; TypeDoc runs on its own
// TypeScript 6, kept in that package, never the projects' TypeScript.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { GenerateContext, GenerateResult, Generator } from "../generators.ts";
import type { NavItem } from "../site-config.ts";

export interface ApiReferenceOptions {
  /** Package folders, relative to the repository root (`packages/vcs-core`). */
  packages: string[];
  /** The pages' path prefix (default `api`): a package's pages are `/<base>/<name>/...`. */
  base?: string;
  /** The sidebar group's label (default `API`). */
  label?: string;
  /** The `{ generated }` key the sidebar group is returned under (default `api`). */
  key?: string;
  /** Whether the sidebar group starts collapsed (default true). */
  collapsed?: boolean;
}

/**
 * Raw HTML in Markdown ends at a blank line, so a page's HTML goes in as one line: newlines in
 * `<pre>` become character references, the others spaces. A long signature scrolls in its `<pre>`
 * box, so each `<pre>` takes `tabindex="0"`: a keyboard reaches and scrolls it (WCAG 2.1.1,
 * statewalker/statewalker-root#600).
 */
export function oneLineHtml(html: string): string {
  return html
    .split(/(<pre\b[\s\S]*?<\/pre>)/)
    .map((part, i) =>
      i % 2
        ? part
            .replace(/\r?\n/g, "&#10;")
            .replace(/^<pre\b(?![^>]*\btabindex=)/, '<pre tabindex="0"')
        : part.replace(/\s*\r?\n\s*/g, " "),
    )
    .join("")
    .trim();
}

const frontMatter = (data: Record<string, string | undefined>) =>
  [
    "---",
    ...Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${k}: ${JSON.stringify(v)}`),
    "---",
  ].join("\n");

/** A generator writing one page per package (its README) and per exported symbol. */
export function apiReference(options: ApiReferenceOptions): Generator {
  const base = (options.base ?? "api").replace(/^\/+|\/+$/g, "");
  return async ({ repoRoot, contentDir }: GenerateContext): Promise<GenerateResult> => {
    // Loaded only when a site generates API pages: TypeDoc and its TypeScript are large.
    const { apiPages } = await import("@statewalker/site-api-reference");
    const { runTypedoc } = await import("@statewalker/site-api-reference/typedoc");
    let count = 0;
    const items: NavItem[] = [];
    for (const path of options.packages) {
      const dir = resolve(repoRoot, path);
      const name: string = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name;
      const slug = `${base}/${name.replace(/^@[^/]+\//, "")}`;
      const folderOf = (page: string) => join(contentDir, ...page.split("/"));
      const pages = apiPages(await runTypedoc(dir), {
        base: slug,
        // A link to a package file, made relative to the page written here: the site's links
        // then take it where the same link in the repository's Markdown goes.
        fileLink: (file, page) =>
          relative(folderOf(page), resolve(dir, file)).split(sep).map(encodeURIComponent).join("/"),
      });
      for (const page of pages) {
        const folder = folderOf(page.slug);
        mkdirSync(folder, { recursive: true });
        writeFileSync(
          join(folder, "index.md"),
          `${frontMatter({ title: page.title, description: page.description })}\n\n${oneLineHtml(page.html)}\n`,
        );
      }
      count += pages.length;
      items.push({ page: slug, label: name });
    }
    return {
      pages: count,
      nav: {
        [options.key ?? "api"]: [
          { label: options.label ?? "API", collapsed: options.collapsed ?? true, items },
        ],
      },
    };
  };
}
