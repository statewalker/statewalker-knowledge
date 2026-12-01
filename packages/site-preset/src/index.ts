// statewalker's site rules, run by `@statewalker/site-checks` for a site whose config names
// `preset: "@statewalker/site-preset"`: required sections, a described tag vocabulary, and the
// glossary lint against the root glossary, read through the site's sources.
import type { Problem, SitePreset, StaticRule, StaticRuleContext } from "@statewalker/site-checks";
import { glossaryTerms, termKey } from "./glossary.ts";
import { rootTermLinker } from "./root-terms.ts";
import { TOKENS_CSS } from "./tokens.ts";

export { type GlossaryTerm, glossaryTerms, termKey } from "./glossary.ts";
export { type RootTermLinker, rootTermLinker, termAnchor } from "./root-terms.ts";
export { TOKENS_CSS } from "./tokens.ts";

export const PRESET_NAME = "@statewalker/site-preset";
const CONFIG = "site/site.config.ts";

/**
 * The sections every statewalker site has. A section is there when a page's slug (or its last
 * segment) is one of its slugs, or a nav entry carries its title.
 */
export const REQUIRED_SECTIONS: { title: string; slugs: string[] }[] = [
  { title: "Home", slugs: [""] },
  { title: "Getting started", slugs: ["getting-started"] },
  { title: "Concepts", slugs: ["concepts"] },
  { title: "Architecture", slugs: ["architecture"] },
  { title: "API reference", slugs: ["api", "api-reference"] },
  { title: "Glossary", slugs: ["glossary"] },
];

export interface StatewalkerPresetOptions {
  /**
   * The root glossary, as a project path through the site's sources. Default:
   * `sources/root/GLOSSARY.md` (statewalker-root mounted as the source `root`).
   */
  rootGlossary?: string;
  /**
   * The root glossary's page, where root-term links point (`<url>#term-<slug>`). Default:
   * `https://statewalker.com/glossary/`, the hub rendering the root glossary as its `glossary`
   * page with this preset (which gives each term its anchor there).
   */
  rootGlossaryUrl?: string;
}

/** A page as the generator hands it to a preset's page transform. */
export interface PresetPage {
  slug: string;
  /** Project-relative source file: `site/pages/guide.md`, `sources/root/GLOSSARY.md`. */
  source: string;
}

/** What the generator gives a preset once per build, after the pages are collected. */
export interface PresetBuildContext {
  /** A project-relative file's text (sources mounted under `sources/<name>/`), or `undefined`. */
  read(path: string): Promise<string | undefined>;
}

/** Rewrites a page's rendered HTML. */
export type PageHtmlTransform = (html: string, page: PresetPage) => string;

/**
 * The statewalker preset: the checks' rules plus what the generator applies when it builds a site
 * naming the preset (its default tokens and the root-term links).
 */
export interface StatewalkerPreset extends SitePreset {
  /** The default tokens as CSS text: loaded after the theme, before the site's themeOverride. */
  tokensCss: string;
  /** The page transform of a build: root-term links (none when the root glossary is missing). */
  pageHtml(ctx: PresetBuildContext): Promise<PageHtmlTransform | undefined>;
}

const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

interface NavLike {
  page?: string;
  title?: string;
  children?: NavLike[];
}

const sections: StaticRule = {
  name: "required sections",
  check({ config, pages }) {
    const slugs = new Set(pages.map((p) => p.slug));
    for (const slug of Object.values(config.repoFiles ?? {})) slugs.add(slug);
    if (Object.keys(config.api ?? {}).length) slugs.add("api");
    const titles = new Set<string>();
    const visit = (entries: NavLike[]) => {
      for (const e of entries) {
        if (isText(e.title)) titles.add(termKey(e.title));
        if (e.children) visit(e.children);
      }
    };
    visit((config.nav ?? []) as NavLike[]);
    const has = (s: { title: string; slugs: string[] }) =>
      titles.has(termKey(s.title)) ||
      [...slugs].some((slug) =>
        s.slugs.some((want) =>
          want === "" ? slug === "" : slug === want || slug.endsWith(`/${want}`),
        ),
      );
    return REQUIRED_SECTIONS.filter((s) => !has(s)).map((s) => ({
      page: CONFIG,
      message: `missing required section: ${s.title}`,
    }));
  },
};

const tags: StaticRule = {
  name: "described tags",
  check({ config }) {
    const t = config.tags;
    if (!t || Array.isArray(t) || typeof t !== "object" || !Object.keys(t).length)
      return [
        { page: CONFIG, message: "tags: declare the tag vocabulary, each tag with a description" },
      ];
    return Object.entries(t)
      .filter(([, description]) => !isText(description))
      .map(([name]) => ({ page: CONFIG, message: `tag ${name} has no description` }));
  },
};

/** The project's glossaries: a repository file rendered as `glossary`, and glossary pages. */
async function projectGlossaries(ctx: StaticRuleContext) {
  const out: { path: string; text: string }[] = [];
  for (const [file, slug] of Object.entries(ctx.config.repoFiles ?? {})) {
    if (slug !== "glossary" && !slug.endsWith("/glossary")) continue;
    const text = await ctx.read(file);
    if (text !== undefined) out.push({ path: file, text });
  }
  for (const p of ctx.pages)
    if (p.slug === "glossary" || p.slug.endsWith("/glossary"))
      out.push({ path: p.path, text: p.text });
  return out;
}

function glossaryLint(rootGlossary: string): StaticRule {
  return {
    name: "glossary lint",
    async check(ctx) {
      const root = await ctx.read(rootGlossary);
      if (root === undefined) {
        const source = rootGlossary.match(/^sources\/([^/]+)\//)?.[1] ?? "root";
        return [
          {
            page: CONFIG,
            message: `root glossary not found: ${rootGlossary} (mount statewalker-root as the source ${source})`,
          },
        ];
      }
      const rootTerms = new Map(glossaryTerms(root).map((t) => [termKey(t.term), t.term]));
      const problems: Problem[] = [];
      for (const g of await projectGlossaries(ctx)) {
        for (const { term, line } of glossaryTerms(g.text)) {
          const rootTerm = rootTerms.get(termKey(term));
          if (rootTerm)
            problems.push({
              page: g.path,
              message: `redefines the root glossary term "${rootTerm}" (line ${line}): link to the root glossary instead`,
            });
        }
      }
      return problems;
    },
  };
}

/** The statewalker preset, reading the root glossary where `options` say. */
export function createStatewalkerPreset(options: StatewalkerPresetOptions = {}): StatewalkerPreset {
  const rootGlossary = options.rootGlossary ?? "sources/root/GLOSSARY.md";
  const rootGlossaryUrl = options.rootGlossaryUrl ?? "https://statewalker.com/glossary/";
  return {
    name: PRESET_NAME,
    rules: [sections, tags, glossaryLint(rootGlossary)],
    tokens: `${PRESET_NAME}/tokens.css`,
    tokensCss: TOKENS_CSS,
    async pageHtml({ read }) {
      const root = await read(rootGlossary);
      if (root === undefined) return undefined;
      const linker = rootTermLinker(root, rootGlossaryUrl);
      return (html, page) =>
        page.source === rootGlossary ? linker.anchor(html) : linker.link(html);
    },
  };
}

/** The preset a site names with `preset: "@statewalker/site-preset"`. */
export const statewalkerPreset: StatewalkerPreset = createStatewalkerPreset();
export default statewalkerPreset;
