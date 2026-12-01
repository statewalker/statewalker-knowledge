// The files a site gives its host and search engines: `_headers` (security headers and the CSP),
// `robots.txt` and `sitemap.xml`, plus the tag index the tag pages are built from.
import type { SiteConfig } from "../config.ts";
import type { PageModel } from "./pages.ts";

export const pageHref = (slug: string) => `/${slug}${slug ? "/" : ""}`;
export const tagHref = (tag: string) => `/tags/${encodeURIComponent(tag)}/`;

/** Every tag used, sorted, with its pages in page order. */
export function tagIndex(pages: PageModel[]): { tag: string; pages: PageModel[] }[] {
  const byTag = new Map<string, PageModel[]>();
  for (const p of pages) for (const t of p.tags) byTag.set(t, [...(byTag.get(t) ?? []), p]);
  return [...byTag.keys()].sort().map((tag) => ({ tag, pages: byTag.get(tag) ?? [] }));
}

/** The text of every inline script that runs (`<script>` with no `src`, not a JSON data block). */
export function inlineScripts(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1] ?? "";
    if (/\bsrc=/.test(attrs) || /type="application\/(ld\+)?json"/.test(attrs)) continue;
    out.push(m[2] ?? "");
  }
  return out;
}

/** A CSP hash source: `'sha256-<base64>'` of the script's UTF-8 text. */
export async function cspHash(text: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
  let s = "";
  for (const b of digest) s += String.fromCharCode(b);
  return `'sha256-${btoa(s)}'`;
}

/**
 * CSP3's fallback lists: a fetch directive the
 * policy lacks is governed by the first of these it has. Fetch directives not listed fall back to
 * `default-src` alone; other directives (`sandbox`, `report-uri`…) have no fallback.
 */
const CSP_FALLBACKS: Record<string, string[]> = {
  "script-src-elem": ["script-src", "default-src"],
  "script-src-attr": ["script-src", "default-src"],
  "style-src-elem": ["style-src", "default-src"],
  "style-src-attr": ["style-src", "default-src"],
  "worker-src": ["child-src", "script-src", "default-src"],
  "frame-src": ["child-src", "default-src"],
  "fenced-frame-src": ["frame-src", "child-src", "default-src"],
  "child-src": ["default-src"],
  "script-src": ["default-src"],
  "style-src": ["default-src"],
  "connect-src": ["default-src"],
  "font-src": ["default-src"],
  "img-src": ["default-src"],
  "manifest-src": ["default-src"],
  "media-src": ["default-src"],
  "object-src": ["default-src"],
  "prefetch-src": ["default-src"],
};

function fallbackDepth(name: string): number {
  const first = CSP_FALLBACKS[name]?.[0];
  return first ? 1 + fallbackDepth(first) : 0;
}

/** The sources a directive the policy lacks is governed by now: its first present fallback's. */
function fallbackSources(name: string, directives: Map<string, string[]>): string[] {
  for (const fallback of CSP_FALLBACKS[name] ?? []) {
    const sources = directives.get(fallback);
    if (sources) return sources;
  }
  return [];
}

/**
 * The strict default: everything from the site's own origin, inline scripts only by hash, the
 * statistics host for its script and events, then the site's extension added per directive (a
 * directive the defaults lack starts from the sources its CSP fallback gives, so an extension only
 * ever adds sources).
 * Inline styles stay allowed: charts and inputs (Plot, Inputs, the inspector) set them.
 */
export function contentSecurityPolicy(o: {
  scriptHashes: string[];
  statisticsOrigin?: string;
  extension?: Record<string, string[]>;
}): string {
  const stats = o.statisticsOrigin ? [o.statisticsOrigin] : [];
  const directives = new Map<string, string[]>([
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", ...o.scriptHashes, ...stats]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:"]],
    ["font-src", ["'self'", "data:"]],
    ["connect-src", ["'self'", ...stats]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'self'"]],
  ]);
  // Fallbacks first, so a new directive is seeded from its fallback as already extended.
  const extension = Object.entries(o.extension ?? {}).sort(
    ([a], [b]) => fallbackDepth(a) - fallbackDepth(b),
  );
  for (const [name, sources] of extension) {
    const current = directives.get(name) ?? [...fallbackSources(name, directives)];
    directives.set(name, [...current, ...sources.filter((s) => !current.includes(s))]);
  }
  return [...directives].map(([name, values]) => [name, ...values].join(" ")).join("; ");
}

/** `_headers` (Cloudflare/Netlify format): one block for every path. */
export function headersFile(o: { config: SiteConfig; preview: boolean; csp: string }): string {
  const headers: Record<string, string> = {
    "Content-Security-Policy": o.csp,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    ...(o.preview ? { "X-Robots-Tag": "noindex" } : {}),
    ...o.config.headers,
  };
  const lines = Object.entries(headers).map(([k, v]) => `  ${k}: ${v}`);
  return `/*\n${lines.join("\n")}\n`;
}

export function robotsTxt(o: { origin?: string; preview: boolean }): string {
  if (o.preview) return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\nAllow: /\n${o.origin ? `Sitemap: ${o.origin}/sitemap.xml\n` : ""}`;
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function sitemapXml(origin: string, paths: string[]): string {
  const urls = paths.map((p) => `  <url><loc>${escapeXml(origin + p)}</loc></url>`);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`
  );
}
