// `llms.txt` and `llms-full.txt` (https://llmstxt.org): what an agent reads instead of the site's
// pages. `llms.txt` is the site's title and description, then one link per page, grouped as the
// `site.json` navigation groups them (pages outside it under `Optional`), each with its summary
// (`agentSummary`, `description`, else its first paragraph), then the sections
// `site.json` `llms` adds. `llms-full.txt` is every page's Markdown in the same order: cells keep
// their code (they run in a browser; their output is never in the file), links point at the
// site, and a `src` fence shows its file. Both cover the site's default language.

import type { AstroIntegration } from "astro";
import { sourceFence } from "./cells/satteri.ts";
import { type LinkTargets, rewriteLink } from "./links.ts";
import { pageId, pageUrl } from "./pages.ts";
import type { NavItem, SiteConfig } from "./site-config.ts";
import { dirItems } from "./starlight.ts";

/** A page as the two files see it. */
export interface LlmsPage {
  /** The page's id (`guides/start`; `index` is home). */
  id: string;
  title: string;
  description?: string;
  /** Front matter `agentSummary`: what `llms.txt` says of the page instead of its description. */
  agentSummary?: string;
  /** The page's Markdown, without its front matter. */
  body: string;
  /** The page's source file: its relative links and `src` fences are read from it. */
  file?: string;
}

export interface LlmsInput {
  /** `site.json`, its `{ generated }` nav items already expanded. */
  site: SiteConfig;
  pages: LlmsPage[];
  /** The site's `content/` folder (`dir` nav items list it). */
  contentDir: string;
}

interface Section {
  title: string;
  pages: LlmsPage[];
}

/** One line: what the files say of a page or a link. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const linkText = (text: string) => oneLine(text).replace(/[[\]]/g, (c) => `\\${c}`);

/**
 * The first paragraph of a page's Markdown, after its `# title`, as plain text: what the files say
 * of a page with neither `agentSummary` nor `description`, such as a repository README rendered
 * through `sources` (its lead says what the module is for). None when the first block is not a
 * paragraph (a list, a quote, a fence, a table, HTML).
 */
export function leadParagraph(body: string): string | undefined {
  const blocks = body
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((b) => b.split("\n").filter((l) => l.trim()))
    .filter((b) => b.length > 0);
  let titled = false;
  for (const block of blocks) {
    const first = block[0] ?? "";
    // MDX imports and exports come before the content.
    if (/^(import|export)\s/.test(first)) continue;
    const setext = block.length === 2 && /^\s{0,3}(=+|-+)\s*$/.test(block[1] ?? "");
    if (!titled && (/^#\s/.test(first) || setext)) {
      titled = true;
      continue;
    }
    // A list item needs whitespace after its marker, so `**bold**` still starts a paragraph.
    if (setext || /^\s{0,3}([#>|<!]|[-*+](\s|$)|```|~~~|\d+[.)]\s)/.test(first)) return undefined;
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(first)) return undefined;
    if (/^( {4}|\t)/.test(first) || /^\s{0,3}\[[^\]]+\]:/.test(first)) return undefined;
    const text = oneLine(
      block
        .join(" ")
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
        .replace(/\[([^\]]*)\](\([^)]*\)|\[[^\]]*\])/g, "$1") // links: their text
        // inline HTML: real tags only, outside code spans (`<id>.l10n` is a placeholder, not a tag)
        .split(/(`[^`]*`)/)
        .map((part, n) =>
          n % 2 ? part : part.replace(/<!--[\s\S]*?-->|<\/?[a-zA-Z][\w-]*(\s[^>]*)?\/?>/g, ""),
        )
        .join("")
        .replace(/(\*\*|__)(.+?)\1/g, "$2"), // bold
    );
    // A line of badges (images in links) says nothing: the lead is the next block.
    if (text) return text;
    titled = true;
  }
  return undefined;
}

/** What `llms.txt` says of a page: its `agentSummary`, else its `description`, else its lead. */
const summaryOf = (p: LlmsPage) => p.agentSummary ?? p.description ?? leadParagraph(p.body);

/** A site path as the files link it: absolute on the site's `url`, else as it is. */
function siteHref(site: SiteConfig, path: string): string {
  return site.url && path.startsWith("/") && !path.startsWith("//")
    ? new URL(path, site.url).href
    : path;
}

/** Pages in the site's default language: a page under another locale's folder is a translation. */
function defaultLanguage(site: SiteConfig, pages: LlmsPage[]): LlmsPage[] {
  const own = site.defaultLocale ?? "root";
  const others = Object.keys(site.locales ?? {}).filter((key) => key !== "root" && key !== own);
  return pages.filter((p) => !others.some((key) => p.id === key || p.id.startsWith(`${key}/`)));
}

/** The page ids a nav item names, in order (`dir` items list their folder). */
function navIds(item: NavItem, contentDir: string): string[] {
  if ("items" in item) return item.items.flatMap((i) => navIds(i, contentDir));
  if ("page" in item) return [pageId(item.page.replace(/^\/+|\/+$/g, ""))];
  if ("dir" in item) {
    const slugs = (items: ReturnType<typeof dirItems>): string[] =>
      items.flatMap((i) =>
        typeof i !== "object"
          ? []
          : "slug" in i && i.slug
            ? [i.slug]
            : "items" in i
              ? slugs(i.items as typeof items)
              : [],
      );
    return slugs(dirItems(contentDir, item.dir));
  }
  return []; // links leave the site; generated items are expanded before
}

/**
 * The pages by section: the navigation's groups in order (its top-level pages under `Pages`),
 * each page once, where the navigation first names it; then the pages outside it, by id, under
 * `Optional` (llmstxt.org: what an agent may skip).
 */
function sections({ site, pages, contentDir }: LlmsInput): Section[] {
  const byId = new Map(defaultLanguage(site, pages).map((p) => [p.id, p]));
  const listed = new Set<string>();
  const take = (ids: string[]) =>
    ids.flatMap((id) => {
      const p = byId.get(id);
      if (!p || listed.has(id)) return [];
      listed.add(id);
      return [p];
    });
  const out: Section[] = [];
  const pagesSection: Section = { title: "Pages", pages: [] };
  for (const item of site.nav) {
    if ("items" in item || "dir" in item) {
      out.push({ title: item.label, pages: take(navIds(item, contentDir)) });
    } else {
      if (!out.includes(pagesSection)) out.push(pagesSection);
      pagesSection.pages.push(...take(navIds(item, contentDir)));
    }
  }
  const rest = [...byId.values()]
    .filter((p) => !listed.has(p.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return [...out, { title: "Optional", pages: rest }].filter((s) => s.pages.length);
}

/** `llms.txt`: the site, then its pages by section, then `site.json`'s own sections. */
export function llmsTxt(input: LlmsInput): string {
  const { site } = input;
  const lines = [`# ${oneLine(site.title)}`, ""];
  if (site.description) lines.push(`> ${oneLine(site.description)}`, "");
  lines.push(
    `Every page's full text, in one file: [llms-full.txt](${siteHref(site, "/llms-full.txt")})`,
    "",
  );
  // A space or a parenthesis would end the link's destination: encoded, as a URL holds them.
  const item = (label: string, href: string, about?: string) =>
    `- [${linkText(label)}](${href.replace(/[\s()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)})${about ? `: ${oneLine(about)}` : ""}`;
  const all = sections(input);
  const optional = all.at(-1)?.title === "Optional" ? all.pop() : undefined;
  for (const s of all) {
    lines.push(`## ${oneLine(s.title)}`, "");
    for (const p of s.pages) lines.push(item(p.title, siteHref(site, pageUrl(p.id)), summaryOf(p)));
    lines.push("");
  }
  for (const s of site.llms ? (site.llms.sections ?? []) : []) {
    lines.push(`## ${oneLine(s.title)}`, "");
    for (const l of s.links) lines.push(item(l.label, siteHref(site, l.link), l.description));
    lines.push("");
  }
  if (optional) {
    lines.push("## Optional", "");
    for (const p of optional.pages)
      lines.push(item(p.title, siteHref(site, pageUrl(p.id)), summaryOf(p)));
    lines.push("");
  }
  return lines.join("\n");
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * A page's Markdown as `llms-full.txt` holds it: its first `# heading` dropped when it is the
 * title (the file heads each page with its title), links pointed at the site, `src` fences
 * filled with their file. Code fences are left as they are.
 */
function pageMarkdown(
  site: SiteConfig,
  p: LlmsPage,
  targets: LinkTargets & { repoRoot: string },
): string {
  const lines = p.body.replace(/\r\n?/g, "\n").split("\n");
  const first = lines.findIndex((l) => l.trim());
  const heading = first >= 0 ? /^#\s+(.+?)\s*#*\s*$/.exec(lines[first] ?? "") : null;
  if (heading && heading[1]?.replace(/`/g, "").trim() === p.title) lines.splice(0, first + 1);
  const link = (url: string) => {
    const to = p.file ? rewriteLink(url, p.file, targets) : undefined;
    return siteHref(site, to ?? url);
  };
  const out: string[] = [];
  let fence: { marker: string; skip: boolean } | undefined;
  for (const line of lines) {
    if (fence) {
      const close = FENCE.exec(line);
      const closes =
        close?.[1]?.[0] === fence.marker[0] &&
        (close[1]?.length ?? 0) >= fence.marker.length &&
        !close[2]?.trim();
      if (closes) {
        out.push(line);
        fence = undefined;
      } else if (!fence.skip) out.push(line);
      continue;
    }
    const open = FENCE.exec(line);
    if (open) {
      const marker = open[1] ?? "```";
      const info = open[2] ?? "";
      const lang = info.trim().split(/\s+/)[0] ?? "";
      const meta = info.trim().slice(lang.length).trim();
      let shown: ReturnType<typeof sourceFence>;
      try {
        shown = p.file ? sourceFence(meta, targets.repoRoot, p.file) : undefined;
      } catch {
        shown = undefined; // the build itself fails on a bad src
      }
      if (shown) {
        out.push(`${marker}${[lang, shown.meta].filter(Boolean).join(" ")}`, shown.value);
        fence = { marker, skip: true };
      } else {
        out.push(line);
        fence = { marker, skip: false };
      }
      continue;
    }
    out.push(
      line
        // [text](url), a reference definition, and <a href="url"> in inline HTML.
        .replace(/(\]\()([^)\s]+)/g, (_, before, url) => before + link(url))
        .replace(/^(\s{0,3}\[[^\]]+\]:\s+)(\S+)/, (_, before, url) => before + link(url))
        .replace(
          /(<a\s[^>]*?\bhref=")([^"]*)(")/gi,
          (_, before, url, after) => before + link(url) + after,
        ),
    );
  }
  return out.join("\n").trim();
}

/** `llms-full.txt`: every page's Markdown, in the order `llms.txt` lists the pages. */
export function llmsFullTxt(input: LlmsInput & { repoRoot: string; blobBase?: string }): string {
  const { site } = input;
  const targets = {
    pages: new Map(input.pages.flatMap((p) => (p.file ? [[p.file, pageUrl(p.id)] as const] : []))),
    repoRoot: input.repoRoot,
    blobBase: input.blobBase,
  };
  const parts = [`# ${oneLine(site.title)}`];
  if (site.description) parts.push(`> ${oneLine(site.description)}`);
  for (const s of sections(input))
    for (const p of s.pages) {
      parts.push(`# ${oneLine(p.title)}`, `URL: ${siteHref(site, pageUrl(p.id))}`);
      // A lead is the page's own first paragraph, which follows: it is not said twice.
      if (p.agentSummary ?? p.description)
        parts.push(`> ${oneLine(p.agentSummary ?? p.description ?? "")}`);
      const body = pageMarkdown(site, p, targets);
      if (body) parts.push(body);
    }
  return `${parts.join("\n\n")}\n`;
}

/** Serves /llms.txt and /llms-full.txt from `entrypoint` (the kit's built `llms-route.mjs`). */
export function llmsRoutes(entrypoint: string): AstroIntegration {
  return {
    name: "@statewalker/site-astro/llms",
    hooks: {
      "astro:config:setup"({ injectRoute }) {
        injectRoute({ pattern: "/[llms].txt", entrypoint, prerender: true });
      },
    },
  };
}
