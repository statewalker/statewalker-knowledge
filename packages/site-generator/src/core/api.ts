// API reference pages: the config's `api` packages, run through TypeDoc by the host (the core
// cannot: TypeDoc needs Node and its own TypeScript) and turned into page models by
// `@statewalker/site-api-reference`.
import { apiPages, type TypedocJson } from "@statewalker/site-api-reference";
import type { SiteConfig } from "../config.ts";
import type { NavItem, PageModel, Problem } from "./pages.ts";

/** Runs TypeDoc over a package folder (relative to the project root) and returns its JSON. */
export type TypedocRunner = (packageDir: string) => Promise<unknown>;

const href = (slug: string) => `/${slug}/`;

/** `@scope/name` -> `api/scope-name`. */
export const apiBase = (name: string) => `api/${name.replace(/^@/, "").replace(/[^\w.-]+/g, "-")}`;

export async function collectApiPages(
  config: SiteConfig,
  typedoc: TypedocRunner | undefined,
  problems: Problem[],
): Promise<{ pages: PageModel[]; nav: NavItem[] }> {
  const pages: PageModel[] = [];
  const children: NavItem[] = [];
  for (const [name, dir] of Object.entries(config.api ?? {})) {
    if (!typedoc) {
      problems.push({
        page: "site.config.ts",
        message: `api: ${name} needs a TypeDoc runner (typedoc)`,
      });
      continue;
    }
    let json: unknown;
    try {
      json = await typedoc(dir);
    } catch (e) {
      problems.push({ page: dir, message: `api: ${(e as Error).message}` });
      continue;
    }
    for (const p of apiPages(json as TypedocJson, { base: apiBase(name) })) {
      pages.push({
        slug: p.slug,
        title: p.title,
        description: p.description,
        source: dir,
        html: `<div class="prose-block api-page" data-api-kind="${p.kind}">${p.html}</div>`,
        cellsModule: "",
        cells: [],
        tags: [],
      });
      children.push({ title: p.title, href: href(p.slug) });
    }
  }
  return { pages, nav: children.length ? [{ title: "API reference", children }] : [] };
}
