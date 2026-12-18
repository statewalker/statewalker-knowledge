// The site standard of statewalker-root#490 (Statistics, SEO and privacy) beyond the pages:
// `_headers` with a strict Content Security Policy, `_redirects`, `robots.txt`, the head tags
// every page shares (statistics, social card, `noindex` on previews). Per-page tags (JSON-LD,
// `article:tag`) are set by the route middleware in seo.ts.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { StarlightUserConfig } from "@astrojs/starlight/types";
import type { AstroIntegration } from "astro";
import { htmlPages } from "./check/links.ts";
import { CSP_DIRECTIVES, type SiteConfig } from "./site-config.ts";

/** Where the statistics script comes from unless `analytics.src` says otherwise. */
export const DEFAULT_ANALYTICS_SRC = "https://stats.statewalker.com/script.js";

/** The files the kit writes into every build: a site's `public/` may not hold them. */
export const KIT_FILES = ["_headers", "_redirects", "robots.txt"] as const;

/** The files the kit writes for agents (llms.ts), unless `site.json` says `llms: false`. */
export const LLMS_FILES = ["llms.txt", "llms-full.txt"] as const;

const NOINDEX = "noindex, nofollow";

/** The statistics script's URL for a build, or `undefined` (none set, or a preview). */
export function analyticsSrc(site: SiteConfig, preview: boolean): string | undefined {
  return site.analytics && !preview ? (site.analytics.src ?? DEFAULT_ANALYTICS_SRC) : undefined;
}

/** The social card's URL: absolute when the site has a `url`, else a site path. */
export function imageUrl(site: SiteConfig): string | undefined {
  if (!site.image) return undefined;
  if (/^https?:\/\//.test(site.image)) return site.image;
  const path = `/${site.image.replace(/^\/+/, "")}`;
  return site.url ? new URL(path, site.url).href : path;
}

type HeadEntry = NonNullable<StarlightUserConfig["head"]>[number];

/** The head tags every page of a build shares. */
export function standardHead(site: SiteConfig, preview: boolean): HeadEntry[] {
  const head: HeadEntry[] = [];
  if (preview) head.push({ tag: "meta", attrs: { name: "robots", content: NOINDEX } });
  const image = imageUrl(site);
  if (image)
    head.push(
      { tag: "meta", attrs: { property: "og:image", content: image } },
      { tag: "meta", attrs: { name: "twitter:image", content: image } },
    );
  const src = analyticsSrc(site, preview);
  if (src && site.analytics)
    head.push({
      tag: "script",
      attrs: {
        defer: true,
        src,
        "data-website-id": site.analytics.websiteId,
        // Umami counts visits on these hosts only: a dev server or a copy of the site counts none.
        ...(site.url ? { "data-domains": new URL(site.url).hostname } : {}),
      },
    });
  return head;
}

/** A CSP source's hash of a script's text. */
export const cspHash = (text: string) =>
  `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

/** The text of every inline script of a page (JSON data blocks are not run: not counted). */
export function inlineScripts(html: string): string[] {
  const scripts: string[] = [];
  for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = m[1] ?? "";
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
    if (type && type !== "module" && !/javascript|ecmascript/.test(type)) continue;
    scripts.push(m[2] ?? "");
  }
  return scripts;
}

/**
 * The site's Content Security Policy. Scripts run from the site itself, by the hash of each
 * inline script, and from the statistics host; WebAssembly may compile (sha1dc in the cells,
 * Pagefind's search). Nothing else is loaded from elsewhere unless `site.json` `csp` adds it.
 */
export function contentSecurityPolicy(options: {
  scriptHashes: string[];
  statisticsOrigin?: string;
  extra?: SiteConfig["csp"];
}): string {
  const stats = options.statisticsOrigin ? [options.statisticsOrigin] : [];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'wasm-unsafe-eval'", ...stats, ...options.scriptHashes],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...stats],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'self'"],
  };
  for (const name of CSP_DIRECTIVES) {
    const sources = options.extra?.[name];
    if (!sources?.length) continue;
    // A directive the policy does not set falls back to default-src: start from it.
    const current = directives[name] ?? [...(directives["default-src"] ?? [])];
    directives[name] = [...new Set([...current, ...sources])];
  }
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

/** `_headers` (Netlify and Cloudflare Pages format): the kit's blocks, then the site's. */
export function headersFile(options: {
  csp: string;
  preview: boolean;
  headers?: SiteConfig["headers"];
}): string {
  const block = (path: string, headers: Record<string, string>) =>
    `${path}\n${Object.entries(headers)
      .map(([k, v]) => `  ${k}: ${v}`)
      .join("\n")}\n`;
  return [
    block("/*", {
      "Content-Security-Policy": options.csp,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      ...(options.preview ? { "X-Robots-Tag": NOINDEX } : {}),
    }),
    // Astro names its bundles by their content.
    block("/_astro/*", { "Cache-Control": "public, max-age=31536000, immutable" }),
    ...Object.entries(options.headers ?? {}).map(([path, headers]) => block(path, headers)),
  ].join("\n");
}

/** `_redirects`: one `<from> <to> <status>` line per `site.json` redirect. */
export function redirectsFile(redirects: SiteConfig["redirects"]): string {
  return Object.entries(redirects ?? {})
    .map(([from, to]) =>
      typeof to === "string" ? `${from} ${to} 301\n` : `${from} ${to.to} ${to.status}\n`,
    )
    .join("");
}

/** `robots.txt`: everything for a published site (with its sitemap), nothing for a preview. */
export function robotsTxt(site: SiteConfig, preview: boolean): string {
  if (preview) return "User-agent: *\nDisallow: /\n";
  const sitemap = site.url ? `\nSitemap: ${new URL("/sitemap-index.xml", site.url).href}\n` : "";
  return `User-agent: *\nAllow: /\n${sitemap}`;
}

/** Fails a site whose `public/` holds a file the kit writes, naming where its content goes. */
export function checkKitFiles(siteDir: string, site?: SiteConfig): void {
  if (site?.llms !== false)
    for (const name of LLMS_FILES)
      if (existsSync(join(siteDir, "public", name)))
        throw new Error(
          `public/${name}: the kit writes this file; set site.json llms to false to serve your own`,
        );
  const instead: Record<(typeof KIT_FILES)[number], string> = {
    _headers: "use site.json headers (and csp)",
    _redirects: "use site.json redirects",
    "robots.txt": "the kit writes it from site.json url",
  };
  for (const name of KIT_FILES)
    if (existsSync(join(siteDir, "public", name)))
      throw new Error(`public/${name}: the kit writes this file; ${instead[name]}`);
}

/** Writes the standard's files into a finished build (after every other integration). */
export function standardOutputs(options: { site: SiteConfig; preview: boolean }): AstroIntegration {
  const { site, preview } = options;
  return {
    name: "@statewalker/site-astro/standard",
    hooks: {
      "astro:config:done"({ logger }) {
        if (!site.url && !preview)
          logger.warn("site.json has no url: pages get no canonical link, and there is no sitemap");
      },
      "astro:build:done"({ dir }) {
        const outDir = fileURLToPath(dir);
        const hashes = new Set<string>();
        for (const path of htmlPages(outDir)) {
          const file = path.endsWith("/") ? join(outDir, path, "index.html") : join(outDir, path);
          for (const script of inlineScripts(readFileSync(file, "utf8")))
            hashes.add(cspHash(script));
        }
        const src = analyticsSrc(site, preview);
        const csp = contentSecurityPolicy({
          scriptHashes: [...hashes].sort(),
          statisticsOrigin: src ? new URL(src).origin : undefined,
          extra: site.csp,
        });
        writeFileSync(
          join(outDir, "_headers"),
          headersFile({ csp, preview, headers: site.headers }),
        );
        writeFileSync(join(outDir, "_redirects"), redirectsFile(site.redirects));
        writeFileSync(join(outDir, "robots.txt"), robotsTxt(site, preview));
      },
    },
  };
}
