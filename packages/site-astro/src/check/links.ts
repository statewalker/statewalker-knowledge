// The static half of `sw-site check`: every `<a href>` of the built site that stays on the site
// must name a page or file the build wrote, and its `#fragment` an element of that page.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { LLMS_FILES, type SiteConfig } from "../site-config.ts";

export interface Problem {
  /** The page the problem is on, as the path a browser asks for (`/guide/`). */
  page: string;
  kind:
    | "broken-link"
    | "missing-anchor"
    | "cell"
    | "console"
    | "page-error"
    | "outside-request"
    | "failed-request"
    | "check-hook"
    | "csp"
    | "privacy"
    | "redirected"
    | "a11y"
    | "phone-width"
    | "llms";
  message: string;
}

/** Every HTML file of a built site, as the path a browser asks for, sorted. */
export function htmlPages(outDir: string): string[] {
  return (readdirSync(outDir, { recursive: true }) as string[])
    .map((f) => f.split("\\").join("/"))
    .filter((f) => f.endsWith(".html"))
    .map((f) =>
      f === "index.html" ? "/" : f.endsWith("/index.html") ? `/${f.slice(0, -10)}` : `/${f}`,
    )
    .sort();
}

/** The file a site path is served from, or `undefined`. */
export function fileOf(outDir: string, path: string): string | undefined {
  let rel: string;
  try {
    rel = decodeURIComponent(path).replace(/^\/+/, "");
  } catch {
    return undefined;
  }
  if (rel.split("/").includes("..")) return undefined;
  const candidates =
    rel === "" || rel.endsWith("/")
      ? [join(outDir, rel, "index.html")]
      : [join(outDir, rel), join(outDir, rel, "index.html"), join(outDir, `${rel}.html`)];
  return candidates.find((f) => existsSync(f) && statSync(f).isFile());
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  apos: "'",
};
const decodeEntities = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|#39|apos);/g, (_, e) => ENTITIES[e] ?? _);

/** The `id`s (and `<a name>`s) of an HTML document. */
function idsOf(html: string): Set<string> {
  const ids = new Set<string>();
  for (const m of html.matchAll(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
    ids.add(decodeEntities(m[1] ?? m[2] ?? ""));
  // `name` is an anchor only on `<a>` (not `<meta name>` or a form field's).
  for (const m of html.matchAll(/<a\s[^>]*?\bname\s*=\s*(?:"([^"]*)"|'([^']*)')/gi))
    ids.add(decodeEntities(m[1] ?? m[2] ?? ""));
  return ids;
}

/** The `href`s of a document's `<a>` elements. */
function linksOf(html: string): string[] {
  const body = html.replace(
    /<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g,
    "",
  );
  return [...body.matchAll(/<a\s[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) =>
    decodeEntities((m[1] ?? m[2] ?? "").trim()),
  );
}

/** Broken internal links and missing anchors of a built site, page by page. */
export function checkLinks(outDir: string): Problem[] {
  const problems: Problem[] = [];
  const ids = new Map<string, Set<string>>();
  const idsAt = (file: string) => {
    let set = ids.get(file);
    if (!set) {
      set = idsOf(readFileSync(file, "utf8"));
      ids.set(file, set);
    }
    return set;
  };
  const origin = "http://site.invalid";
  for (const page of htmlPages(outDir)) {
    const file = fileOf(outDir, page) as string;
    for (const href of new Set(linksOf(readFileSync(file, "utf8")))) {
      if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) continue;
      const url = new URL(href, origin + page);
      const target =
        url.pathname === new URL(page, origin).pathname ? file : fileOf(outDir, url.pathname);
      if (!target) {
        problems.push({ page, kind: "broken-link", message: `${href} (no such page)` });
        continue;
      }
      const fragment = url.hash.slice(1);
      if (!fragment || !target.endsWith(".html")) continue;
      let id: string;
      try {
        id = decodeURIComponent(fragment);
      } catch {
        id = fragment;
      }
      if (!idsAt(target).has(id))
        problems.push({
          page,
          kind: "missing-anchor",
          message: `${href} (no element with that id)`,
        });
    }
  }
  return problems;
}

/**
 * `/llms.txt` and `/llms-full.txt` (unless `site.json` says `llms: false`): both must exist, and
 * every link of `/llms.txt` that stays on the site (a site path, or a URL on the site's `url`)
 * must name a page or file the build wrote, and its `#fragment` an element of that page.
 * `/llms-full.txt` holds the pages' own Markdown: their links are checked on the pages.
 */
export function checkLlms(outDir: string, site: SiteConfig): Problem[] {
  if (site.llms === false) return [];
  const problems: Problem[] = [];
  for (const name of LLMS_FILES)
    if (!fileOf(outDir, `/${name}`))
      problems.push({
        page: `/${name}`,
        kind: "llms",
        message: "missing: the build did not write it",
      });
  const index = fileOf(outDir, "/llms.txt");
  if (!index) return problems;
  const origin = site.url ? new URL(site.url).origin : undefined;
  const local = "http://site.invalid";
  for (const m of readFileSync(index, "utf8").matchAll(/\]\(([^)\s]+)\)/g)) {
    const href = m[1] ?? "";
    let url: URL;
    try {
      url = new URL(href, `${local}/llms.txt`);
    } catch {
      problems.push({ page: "/llms.txt", kind: "broken-link", message: `${href} (not a URL)` });
      continue;
    }
    if (url.origin !== local && url.origin !== origin) continue; // leaves the site
    const target = fileOf(outDir, url.pathname);
    if (!target) {
      problems.push({ page: "/llms.txt", kind: "broken-link", message: `${href} (no such page)` });
      continue;
    }
    const fragment = url.hash.slice(1);
    if (!fragment || !target.endsWith(".html")) continue;
    let id: string;
    try {
      id = decodeURIComponent(fragment);
    } catch {
      id = fragment;
    }
    if (!idsOf(readFileSync(target, "utf8")).has(id))
      problems.push({
        page: "/llms.txt",
        kind: "missing-anchor",
        message: `${href} (no element with that id)`,
      });
  }
  return problems;
}
