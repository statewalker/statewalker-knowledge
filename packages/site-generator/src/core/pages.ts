// Page models from notebook pages read through a FilesApi: front matter (`yaml`), prose
// (markdown-it), and live cells (notebook-build's `parseMarkdown` + `transpileNotebook`) turned
// into one module of notebook-kit `define()` calls per page.
import { type CellDefinition, parseMarkdown, transpileNotebook } from "@statewalker/notebook-build";
import type { FilesApi } from "@statewalker/webrun-files";
import MarkdownIt from "markdown-it";
import { parse as parseYaml } from "yaml";
import type { NavEntry, SiteConfig } from "../config.ts";
import { listFiles, readText, tryReadText } from "./fs.ts";

const md = new MarkdownIt({ html: true, linkify: true });

export interface PageModel {
  slug: string;
  title: string;
  description?: string;
  tags: string[];
  source: string;
  html: string;
  cellsModule: string;
  cells: { id: number; mode: string; inputs: string[]; outputs: string[]; error?: string }[];
}

export interface Problem {
  page: string;
  message: string;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function frontMatter(text: string): { data: Record<string, unknown>; content: string } {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { data: {}, content: text };
  return {
    data: (parseYaml(m[1] ?? "") as Record<string, unknown>) ?? {},
    content: text.slice(m[0].length),
  };
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A fence with a `src` attribute: ```ts src="path/to/file.ts#region"``` and an empty body. */
const SNIPPET = /^```(\w+)[ \t]+src="([^"]+)"[^\n]*\n([\s\S]*?)^```[ \t]*$/gm;

/**
 * Replaces every snippet fence with a placeholder (an HTML comment, which markdown passes through
 * untouched) for the code it names, cut from the project's file (the `#region <name>` …
 * `#endregion` lines, or the whole file) and dedented, so shown code is code that is tested. The
 * placeholders are filled after markdown rendering, so the code reaches the page byte for byte
 * (blank lines, lines that look like markdown). A missing file or region is a problem.
 */
async function expandSnippets(
  text: string,
  project: FilesApi,
  page: string,
  problems: Problem[],
): Promise<{ text: string; snippets: Map<string, string> }> {
  const replacements: string[] = [];
  for (const m of text.matchAll(SNIPPET)) {
    const lang = m[1] ?? "";
    const src = m[2] ?? "";
    const [file = "", region] = src.split("#");
    let code = await tryReadText(project, `/${file}`);
    if (code === undefined) {
      problems.push({ page, message: `snippet file not found: ${file}` });
      replacements.push(
        `<pre class="snippet snippet-missing">missing snippet: ${escapeHtml(src)}</pre>`,
      );
      continue;
    }
    if (region) {
      const r = code.match(
        new RegExp(
          `#region ${escapeRegExp(region)}(?![\\w-])[^\\n]*\\n([\\s\\S]*?)\\n[^\\n]*#endregion`,
        ),
      );
      if (!r) {
        problems.push({ page, message: `snippet region not found: ${src}` });
        replacements.push(
          `<pre class="snippet snippet-missing">missing snippet: ${escapeHtml(src)}</pre>`,
        );
        continue;
      }
      code = r[1] ?? "";
    }
    const lines = code.replace(/\s+$/, "").split("\n");
    const indent = Math.min(
      ...lines.filter((l) => l.trim()).map((l) => (l.match(/^\s*/) ?? [""])[0].length),
    );
    code = lines.map((l) => l.slice(indent)).join("\n");
    replacements.push(
      `<figure class="snippet"><figcaption><code>${escapeHtml(file)}</code></figcaption>` +
        `<pre><code class="language-${escapeHtml(lang)}">${escapeHtml(code)}</code></pre></figure>`,
    );
  }
  const nonce = crypto.randomUUID();
  const snippets = new Map<string, string>();
  let i = 0;
  const expanded = text.replace(SNIPPET, () => {
    const token = `<!--snippet-${nonce}-${i}-->`;
    snippets.set(token, replacements[i++] ?? "");
    return token;
  });
  return { text: expanded, snippets };
}

/** What a shown-only fence's language gets while notebook-build parses the page (no cell mode). */
const DISPLAY = "--display";

/**
 * Marks the fences that are shown and not run, so notebook-build keeps them as prose: every fence
 * with a language when `all` (a repository file rendered as a page is documentation, not a
 * notebook), else those whose info says `run=false` (Observable Framework's notation), which is
 * dropped. Only the opening line's language is changed (`ts` to `ts--display`), so the fence keeps
 * its place in lists and quotes; `unmarkDisplay` restores the class after rendering.
 */
export function markDisplayFences(text: string, all: boolean): string {
  const lines = text.split("\n");
  for (const t of md.parse(text, {})) {
    if (t.type !== "fence" || !t.map) continue;
    const [lang = "", ...rest] = t.info.trim().split(/\s+/);
    if (!lang || !(all || rest.includes("run=false"))) continue;
    const i = t.map[0];
    const line = lines[i] ?? "";
    const at = line.indexOf(t.markup) + t.markup.length;
    lines[i] =
      line.slice(0, at) +
      line
        .slice(at)
        .replace(lang, lang + DISPLAY)
        .replace(/[ \t]*\brun=false\b/, "");
  }
  return lines.join("\n");
}

function unmarkDisplay(html: string): string {
  return html.replace(/class="language-([^"]*?)--display"/g, 'class="language-$1"');
}

/** Puts the snippets' HTML in place of their placeholders. */
function fillSnippets(html: string, snippets: Map<string, string>): string {
  if (!snippets.size) return html;
  return html.replace(/<!--snippet-[0-9a-f-]+-\d+-->/g, (token) => snippets.get(token) ?? token);
}

function frontMatterTags(value: unknown, source: string, problems: Problem[]): string[] {
  if (value === undefined || value === null) return [];
  const list = Array.isArray(value) ? value : [value];
  if (list.some((t) => typeof t !== "string")) {
    problems.push({ page: source, message: "front-matter tags must be strings" });
    return [];
  }
  return list as string[];
}

/** Every page tag must come from the site's vocabulary (`tags` in `site.config.ts`). */
export function checkTags(pages: PageModel[], config: SiteConfig, problems: Problem[]): void {
  const tags = config.tags ?? [];
  const declared = new Set(Array.isArray(tags) ? tags : Object.keys(tags));
  const list = [...declared].join(", ") || "none declared";
  for (const p of pages) {
    for (const t of p.tags) {
      if (!declared.has(t)) {
        problems.push({
          page: p.source,
          message: `tag "${t}" is not declared in site.config.ts (tags: ${list})`,
        });
      }
    }
  }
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

/**
 * Cells import their modules with `import()`. The site bundles the pages together with shared
 * chunks, and in a chunked bundle `import()` of a CommonJS module (React, many npm packages)
 * gives only `default`, so `import("react/jsx-runtime").jsx` would be undefined. Each import is
 * therefore marked while the cells are transpiled and becomes a static `import * as` of the page's
 * module, which keeps CommonJS named exports (as a one-file bundle did).
 */
const IMPORT_MARK = "site-generator-import:";

/** Resolves every specifier to its marked form (notebook-build takes `pins.get(s) ?? s`). */
class MarkImports extends Map<string, string> {
  override get(specifier: string): string {
    return IMPORT_MARK + specifier;
  }
}

/** `{ with: { type: "json" } }`: the attributes argument a static import can carry. */
const ATTRIBUTES =
  /^\{\s*(?:with|"with"|'with')\s*:\s*(\{\s*(?:(?:[A-Za-z_$][\w$]*|"[^"\\]*"|'[^'\\]*')\s*:\s*(?:"[^"\\]*"|'[^'\\]*')\s*(?:,\s*|(?=\})))*\})\s*,?\s*\}$/;

/** The end (exclusive) of the balanced `{…}` starting at `from`, strings skipped; -1 if none. */
function braceEnd(text: string, from: number): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i + 1;
  }
  return -1;
}

/**
 * The cells' module: their marked `import("…"[, { with: {…} }])` calls made static imports of the
 * module, and `import.meta.resolve("…")` (a marked string) given back its specifier. A marked
 * import in any other form (attributes from a variable…) is a problem of `page`: no marker may
 * reach the bundler, which would take it for a package name.
 */
export function cellsModuleOf(defines: string[], page: string, problems: Problem[]): string {
  if (!defines.length) return "";
  const imports = new Map<string, { spec: string; attributes: string; name: string }>();
  const call = new RegExp(`import\\(\\s*"${IMPORT_MARK}((?:[^"\\\\]|\\\\.)*)"\\s*`, "g");
  let failed = false;
  const body = defines.map((d) => {
    let result = "";
    let last = 0;
    for (const m of d.matchAll(call)) {
      if (m.index < last) continue;
      const spec = JSON.parse(`"${m[1]}"`) as string;
      let at = m.index + m[0].length;
      let attributes = "";
      if (d[at] === ")") {
        at++;
      } else {
        const open = d[at] === "," ? d.slice(at + 1).search(/\S/) + at + 1 : -1;
        const close = d[open] === "{" ? braceEnd(d, open) : -1;
        const found = close < 0 ? null : ATTRIBUTES.exec(d.slice(open, close));
        const rest = close < 0 ? null : /^\s*(?:,\s*)?\)/.exec(d.slice(close));
        if (!found || !rest) {
          problems.push({
            page,
            message: `import(${JSON.stringify(spec)}, …): only literal import attributes ({ with: { … } }) can be bundled`,
          });
          failed = true;
          continue;
        }
        attributes = found[1] ?? "";
        at = close + rest[0].length;
      }
      const key = `${spec}\0${attributes}`;
      let entry = imports.get(key);
      if (!entry) {
        entry = { spec, attributes, name: `__import${imports.size}` };
        imports.set(key, entry);
      }
      result += `${d.slice(last, m.index)}Promise.resolve(${entry.name})`;
      last = at;
    }
    // What is left marked is `import.meta.resolve("…")`, transpiled to the marked string.
    return (result + d.slice(last)).replaceAll(`"${IMPORT_MARK}`, '"');
  });
  if (!failed && body.some((b) => b.includes(IMPORT_MARK))) {
    problems.push({ page, message: "a cell imports a module in a form that cannot be bundled" });
    failed = true;
  }
  if (failed) return "";
  return [
    `import { define } from "@observablehq/notebook-kit/runtime";`,
    ...[...imports.values()].map(
      ({ spec, attributes, name }) =>
        `import * as ${name} from ${JSON.stringify(spec)}${attributes ? ` with ${attributes}` : ""};`,
    ),
    ...body,
  ].join("\n");
}

export async function buildPage(
  text: string,
  slug: string,
  source: string,
  project: FilesApi,
  problems: Problem[],
): Promise<PageModel> {
  const fm = frontMatter(text);
  const expanded = await expandSnippets(fm.content, project, source, problems);
  const nb = parseMarkdown(markDisplayFences(expanded.text, !source.startsWith("site/pages/")));
  const defs = transpileNotebook(nb, new MarkImports());
  const prose = new Map(nb.cells.map((c) => [c.id, c.value]));
  const parts: string[] = [];
  const defines: string[] = [];
  for (const cell of defs) {
    if (cell.mode === "md" || (!cell.body && !cell.error)) {
      const html = fillSnippets(
        unmarkDisplay(md.render(prose.get(cell.id) ?? "")),
        expanded.snippets,
      );
      parts.push(`<div class="prose-block">${html}</div>`);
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
  return {
    slug,
    title: (fm.data.title as string | undefined) ?? nb.title ?? slug,
    description: fm.data.description as string | undefined,
    tags: frontMatterTags(fm.data.tags, source, problems),
    source,
    html: parts.join("\n"),
    cellsModule: cellsModuleOf(defines, source, problems),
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

/**
 * Every `site/pages/**\/*.md`, in folder order (`index.md` is its folder's page), then the
 * repository files the config renders as pages (`repoFiles`: README, GLOSSARY, CHANGELOG…).
 */
export async function collectPages(
  project: FilesApi,
  config: SiteConfig,
  problems: Problem[],
): Promise<PageModel[]> {
  const pages: PageModel[] = [];
  for (const rel of await listFiles(project, "/site/pages")) {
    if (!rel.endsWith(".md")) continue;
    const name = rel.replace(/\.md$/, "");
    const slug = name === "index" ? "" : name.replace(/\/index$/, "");
    const source = `site/pages/${rel}`;
    pages.push(
      await buildPage(await readText(project, `/${source}`), slug, source, project, problems),
    );
  }
  for (const [file, slug] of Object.entries(config.repoFiles ?? {})) {
    const text = await tryReadText(project, `/${file}`);
    if (text === undefined) {
      problems.push({ page: "site.config.ts", message: `repository file not found: ${file}` });
      continue;
    }
    pages.push(await buildPage(text, slug, file, project, problems));
  }
  return pages;
}

export interface NavItem {
  title: string;
  href?: string;
  children?: NavItem[];
}

/** The config's table of contents, then every page it doesn't list, in folder order. */
export function buildNav(pages: PageModel[], config: SiteConfig, problems: Problem[]): NavItem[] {
  const bySlug = new Map(pages.map((p) => [p.slug, p]));
  const listed = new Set<string>();
  const href = (slug: string) => `/${slug}${slug ? "/" : ""}`;
  const toItem = (e: NavEntry): NavItem => {
    if (e.page !== undefined) {
      const p = bySlug.get(e.page);
      if (!p)
        problems.push({ page: "site.config.ts", message: `nav entry names no page: ${e.page}` });
      listed.add(e.page);
      return { title: e.title ?? p?.title ?? e.page, href: href(e.page) };
    }
    return { title: e.title ?? "", children: (e.children ?? []).map(toItem) };
  };
  const nav = (config.nav ?? []).map(toItem);
  for (const p of pages) if (!listed.has(p.slug)) nav.push({ title: p.title, href: href(p.slug) });
  return nav;
}
