// statewalker's site rules, run by `@statewalker/site-checks` for a site whose config names
// `preset: "@statewalker/site-preset"`: required sections, a described tag vocabulary, and the
// glossary lint against the root glossary, read through the site's sources.
import type { Problem, SitePreset, StaticRule, StaticRuleContext } from "@statewalker/site-checks";
import { glossaryTerms, termKey } from "./glossary.ts";

export { type GlossaryTerm, glossaryTerms, termKey } from "./glossary.ts";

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
export function createStatewalkerPreset(options: StatewalkerPresetOptions = {}): SitePreset {
  return {
    name: PRESET_NAME,
    rules: [sections, tags, glossaryLint(options.rootGlossary ?? "sources/root/GLOSSARY.md")],
    tokens: `${PRESET_NAME}/tokens.css`,
  };
}

/** The preset a site names with `preset: "@statewalker/site-preset"`. */
export const statewalkerPreset: SitePreset = createStatewalkerPreset();
export default statewalkerPreset;
