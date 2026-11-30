import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { type CellDefinition, parseMarkdown, transpileNotebook } from "@statewalker/notebook-build";
import matter from "gray-matter";
import MarkdownIt from "markdown-it";
import type { NavEntry, SiteConfig } from "./config.ts";

const md = new MarkdownIt({ html: true, linkify: true });

/** A page model: everything the theme needs to render one page, and nothing engine-specific. */
export interface PageModel {
  slug: string; // "" for the home page
  title: string;
  description?: string;
  tags: string[];
  source: string; // path relative to the project root
  /** Body HTML: prose and one empty `<div id="cell-N">` root per live cell, in document order. */
  html: string;
  /** The page's cell module: `define()` calls, bundled by the build. Empty when no live cells. */
  cellsModule: string;
  cells: { id: number; mode: string; inputs: string[]; outputs: string[]; error?: string }[];
}

export interface Problem {
  page: string;
  message: string;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Snippets: a fence with `src="path#region"` is never run; its body is cut from a file of the
 * project (a tested file), so shown code can't drift from code that runs.
 */
function expandSnippets(
  text: string,
  projectDir: string,
  page: string,
  problems: Problem[],
): string {
  return text.replace(
    /^```(\w+)[ \t]+src="([^"]+)"[^\n]*\n([\s\S]*?)^```[ \t]*$/gm,
    (_m, lang, src) => {
      const [file, region] = String(src).split("#");
      const path = resolve(projectDir, file);
      if (!existsSync(path)) {
        problems.push({ page, message: `snippet file not found: ${file}` });
        return `<pre class="snippet snippet-missing">missing snippet: ${escapeHtml(src)}</pre>`;
      }
      let code = readFileSync(path, "utf8");
      if (region) {
        const m = code.match(
          new RegExp(`#region ${region}\\b[^\\n]*\\n([\\s\\S]*?)\\n[^\\n]*#endregion`),
        );
        if (!m) problems.push({ page, message: `snippet region not found: ${src}` });
        code = m ? m[1] : code;
      }
      const lines = code.replace(/\s+$/, "").split("\n");
      const indent = Math.min(
        ...lines.filter((l) => l.trim()).map((l) => l.match(/^\s*/)![0].length),
      );
      code = lines.map((l) => l.slice(indent)).join("\n");
      return `<figure class="snippet"><figcaption>${escapeHtml(file)}</figcaption><pre><code class="language-${lang}">${escapeHtml(code)}</code></pre></figure>`;
    },
  );
}

function defineCall(cell: CellDefinition): string {
  const state = `{root: document.getElementById("cell-${cell.id}"), variables: [], expanded: []}`;
  const output = cell.output === undefined ? "" : `"output":${JSON.stringify(cell.output)},`;
  return (
    `define(${state}, {"id":${cell.id},"body":${cell.body},` +
    `"inputs":${JSON.stringify(cell.inputs)},"outputs":${JSON.stringify(cell.outputs)},` +
    `${output}"autodisplay":${JSON.stringify(cell.autodisplay)}});`
  );
}

export function buildPage(
  text: string,
  slug: string,
  source: string,
  projectDir: string,
  problems: Problem[],
): PageModel {
  const fm = matter(text);
  const body = expandSnippets(fm.content, projectDir, source, problems);
  const nb = parseMarkdown(body);
  const defs = transpileNotebook(nb, new Map());
  const prose = new Map(nb.cells.map((c) => [c.id, c.value]));
  const parts: string[] = [];
  const defines: string[] = [];
  for (const cell of defs) {
    if (cell.mode === "md" || (!cell.body && !cell.error)) {
      parts.push(`<div class="prose-block">${md.render(prose.get(cell.id) ?? "")}</div>`);
    } else if (cell.error) {
      problems.push({ page: source, message: `cell ${cell.id} (${cell.mode}): ${cell.error}` });
      parts.push(
        `<div id="cell-${cell.id}" class="cell cell-error">${escapeHtml(cell.error)}</div>`,
      );
    } else {
      parts.push(`<div id="cell-${cell.id}" class="cell" data-mode="${cell.mode}"></div>`);
      defines.push(defineCall(cell));
    }
  }
  const title = (fm.data.title as string) ?? nb.title ?? slug;
  return {
    slug,
    title,
    description: fm.data.description as string | undefined,
    tags: (fm.data.tags as string[] | undefined) ?? [],
    source,
    html: parts.join("\n"),
    cellsModule: defines.length
      ? [`import { define } from "@observablehq/notebook-kit/runtime";`, ...defines].join("\n")
      : "",
    cells: defs
      .filter((c) => c.mode !== "md" && (c.body || c.error))
      .map((c) => ({
        id: c.id,
        mode: c.mode,
        inputs: c.inputs,
        outputs: c.outputs,
        error: c.error,
      })),
  };
}

function walk(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const p = join(dir, name);
      return statSync(p).isDirectory() ? walk(p) : name.endsWith(".md") ? [p] : [];
    });
}

export function collectPages(
  projectDir: string,
  config: SiteConfig,
  problems: Problem[],
): PageModel[] {
  const pagesDir = join(projectDir, "site", "pages");
  const pages = walk(pagesDir).map((file) => {
    const rel = relative(pagesDir, file).replace(/\.md$/, "");
    const slug = rel === "index" ? "" : rel.replace(/\/index$/, "");
    return buildPage(
      readFileSync(file, "utf8"),
      slug,
      relative(projectDir, file),
      projectDir,
      problems,
    );
  });
  for (const [file, slug] of Object.entries(config.repoFiles ?? {})) {
    const path = join(projectDir, file);
    if (!existsSync(path)) {
      problems.push({ page: "site.config.ts", message: `repository file not found: ${file}` });
      continue;
    }
    pages.push(buildPage(readFileSync(path, "utf8"), slug, file, projectDir, problems));
  }
  return pages;
}

export interface NavItem {
  title: string;
  href?: string;
  children?: NavItem[];
}

/** The table of contents: the explicit `nav` first, then every page it doesn't list. */
export function buildNav(pages: PageModel[], config: SiteConfig, problems: Problem[]): NavItem[] {
  const bySlug = new Map(pages.map((p) => [p.slug, p]));
  const listed = new Set<string>();
  const toItem = (e: NavEntry): NavItem => {
    if (e.page !== undefined) {
      const p = bySlug.get(e.page);
      if (!p)
        problems.push({ page: "site.config.ts", message: `nav entry names no page: ${e.page}` });
      listed.add(e.page);
      return { title: e.title ?? p?.title ?? e.page, href: `/${e.page}${e.page ? "/" : ""}` };
    }
    return { title: e.title ?? "", children: (e.children ?? []).map(toItem) };
  };
  const nav = (config.nav ?? []).map(toItem);
  for (const p of pages)
    if (!listed.has(p.slug)) nav.push({ title: p.title, href: `/${p.slug}${p.slug ? "/" : ""}` });
  return nav;
}
