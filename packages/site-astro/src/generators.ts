// Page generators (`site.json` `generators`): modules that write pages, data and served files
// before the build, and return sidebar entries that `{ "generated": "<key>" }` nav items take.
// Their output lives in `<site>/.cache/generated/`, rebuilt on every start, never committed.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type NavItem,
  parseGeneratedNav,
  type SiteConfig,
  SiteConfigError,
} from "./site-config.ts";

/** What a generator gets: where to read from and where to write. */
export interface GenerateContext {
  /** The site folder. */
  siteDir: string;
  /** The repository the site documents (`site.json` `repoRoot`, default the site folder's parent). */
  repoRoot: string;
  /** Markdown written here becomes pages (`examples/one.md` → `/examples/one/`). */
  contentDir: string;
  /** Data the pages' cells import as `@generated/data/<file>`. */
  dataDir: string;
  /** Files served as they are, beside the site's own `public/`. */
  publicDir: string;
}

/** What a generator returns: how many pages it wrote, and sidebar entries by key. */
export interface GenerateResult {
  pages?: number;
  nav?: Record<string, NavItem[]>;
}

export type Generator = (
  context: GenerateContext,
) => GenerateResult | undefined | Promise<GenerateResult | undefined>;

export const generatedDir = (siteDir: string) => join(siteDir, ".cache", "generated");
const navFile = (siteDir: string) => join(generatedDir(siteDir), "nav.json");

/** The repository root of a site: `repoRoot` from the site folder, default its parent. */
export function repoRootOf(siteDir: string, site: SiteConfig): string {
  const root = resolve(siteDir, site.repoRoot ?? "..");
  return existsSync(root) ? realpathSync(root) : root;
}

/**
 * Runs the site's generators in order into a fresh `.cache/generated/`, then gathers the
 * public folder the build serves (`.cache/public/`: the site's `public/` first, then what the
 * generators serve). Returns the sidebar entries by key, also kept in `nav.json`.
 */
export async function runGenerators(
  siteDir: string,
  site: SiteConfig,
  log: (line: string) => void = () => {},
): Promise<Record<string, NavItem[]>> {
  const out = generatedDir(siteDir);
  rmSync(out, { recursive: true, force: true });
  const context: GenerateContext = {
    siteDir,
    repoRoot: repoRootOf(siteDir, site),
    contentDir: join(out, "content"),
    dataDir: join(out, "data"),
    publicDir: join(out, "public"),
  };
  mkdirSync(out, { recursive: true });
  const nav: Record<string, NavItem[]> = {};
  for (const [i, name] of (site.generators ?? []).entries()) {
    const file = resolve(siteDir, name);
    const where = `${join(siteDir, "site.json")} generators[${i}] (${name})`;
    if (!existsSync(file))
      throw new SiteConfigError(where, [{ path: "", message: "file not found" }]);
    const generate = (await import(pathToFileURL(file).href)).default as Generator;
    if (typeof generate !== "function")
      throw new SiteConfigError(where, [{ path: "", message: "has no default export function" }]);
    const started = performance.now();
    const result = (await generate(context)) ?? {};
    for (const [key, items] of Object.entries(parseGeneratedNav(result.nav, where))) {
      if (key in nav)
        throw new SiteConfigError(where, [
          { path: `nav.${key}`, message: "another generator already returned this key" },
        ]);
      nav[key] = items;
    }
    log(
      `[generators] ${name}: ${result.pages ?? "?"} pages in ${Math.round(performance.now() - started)} ms`,
    );
  }
  writeFileSync(navFile(siteDir), JSON.stringify(nav));
  gatherPublic(siteDir, context.publicDir);
  return nav;
}

/** The public folder the build serves: the site's own files first, then the generators'. */
export const publicDirOf = (siteDir: string) => join(siteDir, ".cache", "public");

function gatherPublic(siteDir: string, generatedPublic: string) {
  const dir = publicDirOf(siteDir);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const from of [join(siteDir, "public"), generatedPublic])
    if (existsSync(from))
      for (const name of readdirSync(from))
        if (!existsSync(join(dir, name))) symlinkSync(join(from, name), join(dir, name));
}

/** The sidebar entries the last run of the generators returned. */
export function readGeneratedNav(siteDir: string): Record<string, NavItem[]> {
  const file = navFile(siteDir);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

/**
 * The site's nav with every `{ generated }` item replaced. A key no generator returned fails,
 * unless `strict` is false (`preview`, which runs no generator, drops it).
 */
export function expandNav(
  site: SiteConfig,
  nav: Record<string, NavItem[]>,
  file: string,
  { strict = true }: { strict?: boolean } = {},
): NavItem[] {
  const missing: { path: string; message: string }[] = [];
  const expand = (items: NavItem[], path: string): NavItem[] =>
    items.flatMap((item, i): NavItem[] => {
      const at = `${path}[${i}]`;
      if ("generated" in item) {
        const entries = nav[item.generated];
        if (!entries)
          missing.push({
            path: `${at}.generated`,
            message: `no generator returned "${item.generated}"`,
          });
        return entries ?? [];
      }
      if ("items" in item) return [{ ...item, items: expand(item.items, `${at}.items`) }];
      return [item];
    });
  const expanded = expand(site.nav, "nav");
  if (missing.length && strict) throw new SiteConfigError(file, missing);
  return expanded;
}
