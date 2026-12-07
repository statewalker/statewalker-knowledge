// The standard of statewalker-root#490 (Statistics, SEO and privacy): what every build writes
// besides its pages, and what every page's head carries.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { htmlPages } from "../src/check/links.ts";
import { buildSite, contentSecurityPolicy, parseSiteConfig } from "../src/index.ts";
import { copyFixture, read } from "./support.ts";

const page = (out: string, path: string) => read(join(out, path.replace(/^\//, ""), "index.html"));
const head = (html: string) => /<head>([\s\S]*?)<\/head>/.exec(html)?.[1] ?? "";
const meta = (html: string, key: string) =>
  [
    ...head(html).matchAll(
      new RegExp(`<meta\\s+(?:name|property)="${key}"\\s+content="([^"]*)"`, "g"),
    ),
  ].map((m) => m[1]);
const jsonLd = (html: string) =>
  JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "null");

/** The `_headers` file as its blocks: path pattern → header lines. */
function headerBlocks(text: string): Record<string, Record<string, string>> {
  const blocks: Record<string, Record<string, string>> = {};
  let current: Record<string, string> | undefined;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) blocks[line.trim()] = current = {};
    else if (current) {
      const at = line.indexOf(":");
      current[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
  }
  return blocks;
}
const csp = (value: string) =>
  Object.fromEntries(
    value
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .filter((d) => d[0])
      .map(([name, ...sources]) => [name, sources]),
  );

/** Every inline script of the built pages, hashed as a CSP source. */
function inlineScriptHashes(out: string): string[] {
  const hashes = new Set<string>();
  for (const path of htmlPages(out)) {
    const file = path.endsWith("/") ? join(out, path, "index.html") : join(out, path);
    for (const m of read(file).matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
      const attrs = m[1] ?? "";
      if (/\bsrc=/.test(attrs) || /type="application\/(ld\+)?json"/.test(attrs)) continue;
      hashes.add(
        `'sha256-${createHash("sha256")
          .update(m[2] ?? "")
          .digest("base64")}'`,
      );
    }
  }
  return [...hashes];
}

describe("a published build", () => {
  let site: ReturnType<typeof copyFixture>;
  let out: string;
  beforeAll(async () => {
    site = copyFixture("standard");
    out = (await buildSite({ siteDir: site.dir, logLevel: "error" })).outDir;
  });
  afterAll(() => site.done());

  it("gives every page a description, canonical URL, Open Graph and Twitter tags", () => {
    const tagged = page(out, "/guides/tagged/");
    expect(meta(tagged, "description")).toEqual(["A guide with its own description and tags."]);
    expect(tagged).toContain(
      '<link rel="canonical" href="https://standard.example.com/guides/tagged/"/>',
    );
    expect(meta(tagged, "og:title")).toEqual(["Tagged guide"]);
    expect(meta(tagged, "og:url")).toEqual(["https://standard.example.com/guides/tagged/"]);
    expect(meta(tagged, "og:image")).toEqual(["https://standard.example.com/card.png"]);
    expect(meta(tagged, "twitter:card")).toEqual(["summary_large_image"]);
    expect(meta(tagged, "twitter:image")).toEqual(["https://standard.example.com/card.png"]);
    expect(meta(tagged, "article:tag")).toEqual(["git", "transport"]);
    // A page without its own description takes the site's.
    expect(meta(page(out, "/guides/plain/"), "description")).toEqual([
      "A site that meets the site standard",
    ]);
    expect(meta(page(out, "/guides/plain/"), "article:tag")).toEqual([]);
  });

  it("has no keywords meta and nothing that keeps search engines away", () => {
    for (const path of ["/", "/guides/tagged/"]) {
      expect(meta(page(out, path), "keywords")).toEqual([]);
      expect(meta(page(out, path), "robots")).toEqual([]);
    }
  });

  it("describes a page as a TechArticle in its WebSite, the home page as the WebSite", () => {
    const website = {
      "@type": "WebSite",
      name: "Standard Fixture",
      url: "https://standard.example.com/",
    };
    expect(jsonLd(page(out, "/guides/tagged/"))).toEqual({
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: "Tagged guide",
      description: "A guide with its own description and tags.",
      url: "https://standard.example.com/guides/tagged/",
      inLanguage: "en",
      keywords: ["git", "transport"],
      image: "https://standard.example.com/card.png",
      isPartOf: website,
    });
    expect(jsonLd(page(out, "/"))).toEqual({
      "@context": "https://schema.org",
      ...website,
      description: "A site that meets the site standard",
      inLanguage: "en",
    });
  });

  it("loads the Umami script, counting only the site's host, and links the privacy page from every page", () => {
    for (const path of ["/", "/guides/tagged/"]) {
      const html = page(out, path);
      expect(head(html)).toContain(
        '<script defer src="https://stats.statewalker.com/script.js" data-website-id="0b6a4c58-3f0e-4c5b-9d7e-1f2a3b4c5d6e" data-domains="standard.example.com"></script>',
      );
      expect(html).toMatch(/<a[^>]*href="https:\/\/statewalker\.com\/privacy\/"[^>]*>Privacy<\/a>/);
    }
  });

  it("writes a sitemap of the pages and a robots.txt pointing at it", () => {
    const sitemap = read(join(out, "sitemap-0.xml"));
    expect(sitemap).toContain("<loc>https://standard.example.com/guides/tagged/</loc>");
    expect(existsSync(join(out, "sitemap-index.xml"))).toBe(true);
    expect(read(join(out, "robots.txt"))).toBe(
      "User-agent: *\nAllow: /\n\nSitemap: https://standard.example.com/sitemap-index.xml\n",
    );
  });

  it("writes _redirects from site.json redirects", () => {
    expect(read(join(out, "_redirects"))).toBe(
      "/old-guide/ /guides/tagged/ 301\n/moved/* /guides/:splat 302\n",
    );
  });

  it("writes _headers: a strict CSP, the security headers, the site's own headers", () => {
    const blocks = headerBlocks(read(join(out, "_headers")));
    const all = blocks["/*"] ?? {};
    expect(all["X-Content-Type-Options"]).toBe("nosniff");
    expect(all["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(all["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(all["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=()");
    expect(all["X-Robots-Tag"]).toBeUndefined();
    expect(blocks["/_astro/*"]?.["Cache-Control"]).toBe("public, max-age=31536000, immutable");
    expect(blocks["/guides/*"]).toEqual({ "X-Fixture": "guides" });

    const policy = csp(all["Content-Security-Policy"] ?? "");
    expect(policy["default-src"]).toEqual(["'self'"]);
    // Every inline script by its hash, and no 'unsafe-inline' or 'unsafe-eval' for scripts;
    // WebAssembly (sha1dc, Pagefind) and the statistics host are allowed.
    const hashes = inlineScriptHashes(out);
    expect(hashes.length).toBeGreaterThan(0);
    expect(policy["script-src"]?.sort()).toEqual(
      ["'self'", "'wasm-unsafe-eval'", "https://stats.statewalker.com", ...hashes].sort(),
    );
    expect(policy["connect-src"]).toEqual(["'self'", "https://stats.statewalker.com"]);
    expect(policy["img-src"]).toEqual(["'self'", "data:", "blob:", "https://images.example.org"]);
    expect(policy["object-src"]).toEqual(["'none'"]);
    expect(policy["base-uri"]).toEqual(["'self'"]);
    expect(policy["frame-ancestors"]).toEqual(["'self'"]);
  });
});

describe("a preview build", () => {
  let site: ReturnType<typeof copyFixture>;
  let out: string;
  beforeAll(async () => {
    site = copyFixture("standard");
    out = (await buildSite({ siteDir: site.dir, logLevel: "error", preview: true })).outDir;
  });
  afterAll(() => site.done());

  it("is noindex three ways: meta, X-Robots-Tag and robots.txt", () => {
    expect(meta(page(out, "/guides/tagged/"), "robots")).toEqual(["noindex, nofollow"]);
    expect(headerBlocks(read(join(out, "_headers")))["/*"]?.["X-Robots-Tag"]).toBe(
      "noindex, nofollow",
    );
    expect(read(join(out, "robots.txt"))).toBe("User-agent: *\nDisallow: /\n");
  });

  it("loads no statistics", () => {
    const html = page(out, "/guides/tagged/");
    expect(html).not.toContain("stats.statewalker.com");
    const policy = csp(
      headerBlocks(read(join(out, "_headers")))["/*"]?.["Content-Security-Policy"] ?? "",
    );
    expect(policy["script-src"]).not.toContain("https://stats.statewalker.com");
  });
});

describe("the kit's own files", () => {
  it("refuses a site whose public/ holds _headers, _redirects or robots.txt", async () => {
    const site = copyFixture("standard");
    try {
      mkdirSync(join(site.dir, "public"), { recursive: true });
      writeFileSync(join(site.dir, "public", "_headers"), "/*\n  X-A: b\n");
      await expect(buildSite({ siteDir: site.dir, logLevel: "error" })).rejects.toThrow(
        /public\/_headers: the kit writes this file; use site\.json headers/,
      );
    } finally {
      site.done();
    }
  });
});

describe("site.json for the standard", () => {
  const base = { title: "T", nav: [] };
  it("requires a privacy page with analytics", () => {
    expect(() => parseSiteConfig({ ...base, analytics: { websiteId: "abc" } })).toThrow(
      /privacy: required with analytics/,
    );
  });

  it("takes an https statistics script only", () => {
    expect(() =>
      parseSiteConfig({
        ...base,
        privacy: "/privacy/",
        analytics: { websiteId: "abc", src: "javascript:alert(1)" },
      }),
    ).toThrow(/analytics\.src/);
  });

  it("takes redirects from site paths only, with a redirect status", () => {
    expect(() => parseSiteConfig({ ...base, redirects: { "old/": "/new/" } })).toThrow(
      /redirects\.old\/: /,
    );
    expect(() =>
      parseSiteConfig({ ...base, redirects: { "/old/": { to: "/new/", status: 200 } } }),
    ).toThrow(/redirects\.\/old\/\.status/);
  });

  it("refuses an unknown CSP directive and a source that would weaken the policy", () => {
    expect(() => parseSiteConfig({ ...base, csp: { "script-src-attr": ["x"] } })).toThrow(/csp/);
    expect(() => parseSiteConfig({ ...base, csp: { "script-src": ["'unsafe-inline'"] } })).toThrow(
      /csp\.script-src\[0\]/,
    );
  });

  it("takes CSP sources only as https or wss hosts, never a wildcard", () => {
    for (const source of [
      "https://*",
      "https://*.example.com",
      "*.com",
      "wss:",
      "ws://a.example",
      "http://a.example",
      "'nonce-abc'",
      "filesystem:",
      "'unsafe-allow-redirects'",
    ])
      expect(() => parseSiteConfig({ ...base, csp: { "script-src": [source] } }), source).toThrow(
        /csp\.script-src\[0\]/,
      );
    const ok = parseSiteConfig({
      ...base,
      csp: { "connect-src": ["https://api.example.org", "wss://live.example.org:8443/socket"] },
    });
    expect(ok.csp?.["connect-src"]).toHaveLength(2);
  });

  it("takes `blob:` for scripts only: modules the site's own code builds", () => {
    const ok = parseSiteConfig({ ...base, csp: { "script-src": ["blob:"] } });
    expect(ok.csp?.["script-src"]).toEqual(["blob:"]);
    expect(
      contentSecurityPolicy({ scriptHashes: [], extra: ok.csp }).match(/script-src [^;]*/)?.[0],
    ).toBe("script-src 'self' 'wasm-unsafe-eval' blob:");
    for (const directive of ["connect-src", "frame-src", "style-src"])
      expect(
        () => parseSiteConfig({ ...base, csp: { [directive]: ["blob:"] } }),
        directive,
      ).toThrow(new RegExp(`csp\\.${directive}\\[0\\]`));
  });

  it("refuses headers the kit sets itself, in any letter case", () => {
    for (const name of [
      "Content-Security-Policy",
      "content-security-policy-report-only",
      "X-Robots-Tag",
      "Referrer-Policy",
    ])
      expect(() => parseSiteConfig({ ...base, headers: { "/*": { [name]: "x" } } }), name).toThrow(
        /headers/,
      );
    expect(
      parseSiteConfig({ ...base, headers: { "/*": { "X-Frame-Note": "x" } } }).headers,
    ).toEqual({
      "/*": { "X-Frame-Note": "x" },
    });
  });

  it("reads the redirects back as written", () => {
    const parsed = parseSiteConfig({ ...base, redirects: { "/a/": "/b/" } });
    expect(parsed.redirects).toEqual({ "/a/": "/b/" });
  });
});
