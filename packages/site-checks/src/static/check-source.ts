// The static checks: a project's `site/` folder, read through a FilesApi, against its config.
// Nothing here imports from Node, so the generator runs them in any host before it builds.
import { parseMarkdown, transpileNotebook } from "@statewalker/notebook-build";
import type { FilesApi } from "@statewalker/webrun-files";
import { listFiles, normalize, readText } from "./files.ts";
import {
  cutRegion,
  fences,
  parseFrontMatter,
  snippetSource,
  splitFrontMatter,
  withoutDisplayFences,
  withoutSnippets,
} from "./markdown.ts";

/** One thing wrong: the page (a project-relative path) and the cause. */
export interface Problem {
  page: string;
  message: string;
}

interface NavEntryLike {
  page?: string;
  title?: string;
  children?: NavEntryLike[];
}

/** The parts of `defineSite({...})` the checks read. */
export interface SiteConfigLike {
  title?: unknown;
  description?: unknown;
  url?: unknown;
  themeOverride?: unknown;
  nav?: NavEntryLike[];
  packages?: Record<string, string>;
  repoFiles?: Record<string, string>;
  /** The tag vocabulary: names, or name -> description. */
  tags?: string[] | Record<string, unknown>;
  /** Packages given an API reference: npm name -> package folder. */
  api?: Record<string, string>;
  /** The preset whose rules the site follows, by package name (`@statewalker/site-preset`). */
  preset?: unknown;
}

/** One page of the site as the rules see it. */
export interface StaticPage {
  /** Project-relative path: `site/pages/guide/data.md`. */
  path: string;
  /** The page's URL slug: `guide/data`, `""` for the home page. */
  slug: string;
  /** The front matter (`{}` when there is none or it does not parse). */
  data: Record<string, unknown>;
  /** The Markdown after the front matter. */
  content: string;
  /** The whole file. */
  text: string;
}

export interface StaticRuleContext {
  /** The project, with any sources mounted under `/sources/<name>/`. */
  files: FilesApi;
  config: SiteConfigLike;
  pages: StaticPage[];
  /** A project-relative file's text, or `undefined` when it does not exist. */
  read(path: string): Promise<string | undefined>;
}

/**
 * A check a preset (or a site) adds to the built-in ones. It reads files only, through the
 * context's FilesApi, so it runs wherever the static checks run.
 */
export interface StaticRule {
  name: string;
  check(ctx: StaticRuleContext): Promise<Problem[]> | Problem[];
}

/** A named set of rules, plus the token stylesheet it makes the default (a module specifier). */
export interface SitePreset {
  name: string;
  rules: StaticRule[];
  tokens?: string;
}

export interface CheckSourceOptions {
  /** The project: the folder that holds `site/`. */
  files: FilesApi;
  /** The imported `site/site.config.ts`; without it only the pages are checked. */
  config?: SiteConfigLike;
  /** Rules run after the built-in checks, when there is a config (a preset's rules). */
  rules?: StaticRule[];
}

const CONFIG = "site/site.config.ts";

const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** Runs every static check and returns the problems found, in a stable order. */
export async function checkSource({
  files,
  config,
  rules = [],
}: CheckSourceOptions): Promise<Problem[]> {
  const problems: Problem[] = [];
  const exists = async (rel: string) => {
    const path = normalize(rel);
    return path !== undefined && (await files.exists(`/${path}`));
  };
  if (!(await files.exists(`/${CONFIG}`))) {
    problems.push({ page: CONFIG, message: "missing: a site needs site/site.config.ts" });
  }

  const vocabulary = config ? tagVocabulary(config.tags) : undefined;
  const slugs = new Set<string>();
  const pages: StaticPage[] = [];
  for (const rel of await listFiles(files, "/site/pages")) {
    if (!rel.endsWith(".md")) continue;
    const name = rel.replace(/\.md$/, "");
    const slug = name === "index" ? "" : name.replace(/\/index$/, "");
    slugs.add(slug);
    const page = `site/pages/${rel}`;
    const text = await readText(files, `/${page}`);
    const { yaml, content } = splitFrontMatter(text);
    const data = (yaml !== undefined && parseFrontMatter(yaml).data) || {};
    pages.push({ path: page, slug, data, content, text });
    await checkPage(page, text, {
      problems,
      exists,
      read: (p) => readText(files, `/${p}`),
      vocabulary,
    });
  }

  if (config) {
    const at = (message: string) => problems.push({ page: CONFIG, message });
    if (!isText(config.title)) at("missing title");
    if (!isText(config.description)) at("missing description");
    if (config.url !== undefined && !(isText(config.url) && URL.canParse(config.url)))
      at(`url is not an absolute URL: ${String(config.url)}`);
    if (config.themeOverride !== undefined) {
      if (!isText(config.themeOverride) || !(await exists(`site/${config.themeOverride}`)))
        at(`themeOverride file not found: site/${String(config.themeOverride)}`);
    }
    for (const [name, entry] of Object.entries(config.packages ?? {})) {
      if (!(await exists(entry))) at(`package ${name}: ${entry} not found`);
    }
    for (const [file, slug] of Object.entries(config.repoFiles ?? {})) {
      if (!(await exists(file))) at(`repository file not found: ${file}`);
      slugs.add(slug);
    }
    const visit = (entries: NavEntryLike[]) => {
      for (const e of entries) {
        if (e.page !== undefined && !slugs.has(e.page)) at(`nav entry names no page: ${e.page}`);
        if (e.page === undefined && !e.children?.length)
          at("nav entry has neither page nor children");
        if (e.children) visit(e.children);
      }
    };
    visit(config.nav ?? []);
    if (config.tags !== undefined && !vocabulary)
      at("tags must be a list of names or a map of name to description");
    const read = async (rel: string) => {
      const path = normalize(rel);
      if (path === undefined || !(await files.exists(`/${path}`))) return undefined;
      return readText(files, `/${path}`);
    };
    for (const rule of rules) {
      try {
        problems.push(...(await rule.check({ files, config, pages, read })));
      } catch (e) {
        at(`rule ${rule.name} failed: ${(e as Error).message}`);
      }
    }
  }
  return problems;
}

function tagVocabulary(tags: SiteConfigLike["tags"]): Set<string> | undefined {
  if (tags === undefined) return new Set();
  if (Array.isArray(tags)) return tags.every(isText) ? new Set(tags) : undefined;
  if (tags && typeof tags === "object") return new Set(Object.keys(tags));
  return undefined;
}

async function checkPage(
  page: string,
  text: string,
  ctx: {
    problems: Problem[];
    exists: (rel: string) => Promise<boolean>;
    read: (rel: string) => Promise<string>;
    vocabulary: Set<string> | undefined;
  },
) {
  const at = (message: string) => ctx.problems.push({ page, message });
  const { yaml, content, offset } = splitFrontMatter(text);
  let data: Record<string, unknown> | undefined = {};
  if (yaml !== undefined) {
    const fm = parseFrontMatter(yaml);
    if (fm.error) at(fm.error);
    data = fm.data;
  }

  // Front matter: title (or a `# ` heading), description, declared tags.
  if (data) checkFrontMatter(data, content, at, ctx.vocabulary);
  await checkFences(content, offset, at, ctx);
  checkCells(content, at);
}

function checkFrontMatter(
  data: Record<string, unknown>,
  content: string,
  at: (message: string) => void,
  vocabulary: Set<string> | undefined,
) {
  if (data.title !== undefined ? !isText(data.title) : !/^# \S/m.test(content)) at("missing title");
  if (!isText(data.description)) at("missing description");
  if (data.tags !== undefined) {
    if (!Array.isArray(data.tags) || !data.tags.every(isText)) at("tags must be a list of names");
    else if (vocabulary) {
      for (const tag of data.tags as string[]) {
        if (!vocabulary.has(tag)) at(`tag not declared in site.config.ts tags: ${tag}`);
      }
    }
  }
}

/** Every fence closed; snippet fences resolve to a file and a region. */
async function checkFences(
  content: string,
  offset: number,
  at: (message: string) => void,
  ctx: { exists: (rel: string) => Promise<boolean>; read: (rel: string) => Promise<string> },
) {
  for (const f of fences(content, offset)) {
    if (!f.closed) {
      at(`code fence opened on line ${f.line} is never closed`);
      continue;
    }
    const src = snippetSource(f.info);
    if (!src) continue;
    const hash = src.indexOf("#");
    const file = hash < 0 ? src : src.slice(0, hash);
    const region = hash < 0 ? undefined : src.slice(hash + 1);
    if (!(await ctx.exists(file))) {
      at(`snippet file not found: ${file} (line ${f.line})`);
      continue;
    }
    if (region && cutRegion(await ctx.read(normalize(file) ?? file), region) === undefined) {
      at(`snippet region not found: ${src} (line ${f.line})`);
    }
  }
}

/** Each live cell parses and transpiles. */
function checkCells(content: string, at: (message: string) => void) {
  try {
    const nb = parseMarkdown(withoutDisplayFences(withoutSnippets(content)));
    for (const cell of transpileNotebook(nb, new Map())) {
      if (cell.error) at(`cell ${cell.id} (${cell.mode}): ${cell.error}`);
    }
  } catch (e) {
    at(`page does not parse: ${(e as Error).message}`);
  }
}
