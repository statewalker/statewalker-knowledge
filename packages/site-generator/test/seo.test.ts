// Seam 1: the search-engine and security outputs of the fixture build (head metadata, tag pages,
// sitemap.xml, robots.txt, _headers with the CSP), and preview builds marked noindex three ways.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import * as esbuild from "esbuild-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { type GenerateResult, generate } from "../src/index.ts";
import { FIXTURE, fixtureFiles, SOCIAL_CARD } from "./fixture.ts";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const themeDir = dirname(require.resolve("@statewalker/site-theme/package.json"));
const cacheDir = join(here, "../node_modules/.cache/site-generator-packages");
mkdirSync(cacheDir, { recursive: true });

const readBytes = async (files: FilesApi, path: string) => {
  const parts: Uint8Array[] = [];
  for await (const c of files.read(path)) parts.push(c);
  return new Uint8Array(Buffer.concat(parts));
};
const read = async (files: FilesApi, path: string) =>
  new TextDecoder().decode(await readBytes(files, path));

async function build(files = FIXTURE, preview = false) {
  const out = new MemFilesApi();
  const result = await generate({
    source: await fixtureFiles(files),
    out,
    theme: new NodeFilesApi({ rootDir: themeDir }),
    cache: new NodeFilesApi({ rootDir: cacheDir }),
    esbuild,
    preview,
  });
  return { out, result };
}

describe("the fixture build", () => {
  let out: FilesApi;
  let result: GenerateResult;
  beforeAll(async () => {
    ({ out, result } = await build());
  }, 300_000);

  it("reports no problems", () => {
    expect(result.problems).toEqual([]);
  });

  it("gives every page its description, canonical URL, Open Graph and Twitter tags", async () => {
    const html = await read(out, "/guide/index.html");
    expect(html).toContain("<title>Guide · Tracer site</title>");
    expect(html).toContain('<meta name="description" content="How to write a page."/>');
    expect(html).toContain('<link rel="canonical" href="https://tracer.example.com/guide/"/>');
    expect(html).toContain('<meta property="og:type" content="article"/>');
    expect(html).toContain('<meta property="og:title" content="Guide · Tracer site"/>');
    expect(html).toContain('<meta property="og:description" content="How to write a page."/>');
    expect(html).toContain('<meta property="og:url" content="https://tracer.example.com/guide/"/>');
    expect(html).toContain('<meta property="og:site_name" content="Tracer site"/>');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image"/>');
    expect(html).toContain('<meta name="twitter:title" content="Guide · Tracer site"/>');
    expect(html).toContain('<meta name="twitter:description" content="How to write a page."/>');
    expect(html).not.toContain('name="keywords"');
    expect(html).not.toContain('name="robots"');
  });

  it("tags each page with article:tag, one per tag", async () => {
    const html = await read(out, "/guide/index.html");
    expect(html).toContain('<meta property="article:tag" content="cells"/>');
    expect(html).toContain('<meta property="article:tag" content="guides"/>');
    expect(await read(out, "/index.html")).not.toContain('content="guides"');
  });

  it("describes the page as a TechArticle in its WebSite (JSON-LD)", async () => {
    const html = await read(out, "/guide/index.html");
    const json = html.match(/<script type="application\/ld\+json">([^<]*)<\/script>/)?.[1];
    expect(JSON.parse(json ?? "null")).toMatchObject({
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: "Guide",
      description: "How to write a page.",
      url: "https://tracer.example.com/guide/",
      image: "https://tracer.example.com/social-card.png",
      isPartOf: { "@type": "WebSite", name: "Tracer site", url: "https://tracer.example.com" },
    });
  });

  it("publishes the site's one social card and points every page at it", async () => {
    expect(await readBytes(out, "/social-card.png")).toEqual(SOCIAL_CARD);
    for (const path of ["/index.html", "/guide/index.html"]) {
      const html = await read(out, path);
      expect(html).toContain(
        '<meta property="og:image" content="https://tracer.example.com/social-card.png"/>',
      );
      expect(html).toContain(
        '<meta name="twitter:image" content="https://tracer.example.com/social-card.png"/>',
      );
    }
  });

  it("shows tag chips linking to the tag pages", async () => {
    const html = await read(out, "/guide/index.html");
    expect(html).toMatch(/<a href="\/tags\/cells\/"[^>]*>cells<\/a>/);
    expect(html).toMatch(/<a href="\/tags\/guides\/"[^>]*>guides<\/a>/);
  });

  it("writes one page per tag listing its pages", async () => {
    const listed = async (path: string) => {
      const html = await read(out, path);
      const main = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? "";
      return { html, links: [...main.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)] };
    };
    const cells = await listed("/tags/cells/index.html");
    expect(cells.html).toContain("<title>Tag: cells · Tracer site</title>");
    expect(cells.links.map((m) => [m[1], m[2]])).toEqual([
      ["/guide/", "Guide"],
      ["/", "Home"],
      ["/tags/", "All tags"],
    ]);
    const guides = await listed("/tags/guides/index.html");
    expect(guides.links.map((m) => [m[1], m[2]])).toEqual([
      ["/guide/", "Guide"],
      ["/tags/", "All tags"],
    ]);
  });

  it("writes a tag index with a filter over the tags", async () => {
    const html = await read(out, "/tags/index.html");
    expect(html).toMatch(/<input[^>]*type="search"[^>]*data-tag-filter/);
    expect(html).toMatch(/<li[^>]*data-tag="cells"[^>]*>[\s\S]*?\/tags\/cells\//);
    expect(html).toMatch(/<li[^>]*data-tag="guides"[^>]*>[\s\S]*?\/tags\/guides\//);
    const src = html.match(/<script type="module" src="(\/_assets\/[^"]+\.js)"/)?.[1];
    expect(src).toBeDefined();
    expect(await read(out, src!)).toContain("data-tag-filter");
  });

  it("lists every page and tag page in sitemap.xml", async () => {
    const xml = await read(out, "/sitemap.xml");
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]).sort();
    expect(locs).toEqual(
      [
        "https://tracer.example.com/",
        "https://tracer.example.com/guide/",
        "https://tracer.example.com/tags/",
        "https://tracer.example.com/tags/cells/",
        "https://tracer.example.com/tags/guides/",
      ].sort(),
    );
  });

  it("writes robots.txt allowing everything and naming the sitemap", async () => {
    expect(await read(out, "/robots.txt")).toBe(
      "User-agent: *\nAllow: /\nSitemap: https://tracer.example.com/sitemap.xml\n",
    );
  });

  it("writes _headers with the security headers and a strict CSP", async () => {
    const headers = await read(out, "/_headers");
    expect(headers.startsWith("/*\n")).toBe(true);
    expect(headers).toContain("  X-Content-Type-Options: nosniff\n");
    expect(headers).toContain("  Referrer-Policy: strict-origin-when-cross-origin\n");
    expect(headers).not.toContain("X-Robots-Tag");
    const csp = headers.match(/^ {2}Content-Security-Policy: (.*)$/m)?.[1] ?? "";
    const directives = new Map(
      csp.split(/;\s*/).map((d) => {
        const [name, ...values] = d.trim().split(/\s+/);
        return [name, values] as const;
      }),
    );
    expect(directives.get("default-src")).toEqual(["'self'"]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'self'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'self'"]);
    // The statistics host may run its script and receive its events.
    expect(directives.get("script-src")).toContain("https://stats.example.com");
    expect(directives.get("connect-src")).toEqual(["'self'", "https://stats.example.com"]);
    // The site's CSP extension.
    expect(directives.get("frame-src")).toEqual(["'self'", "https://demo.example.com"]);
    // The theme's inline script runs by its hash, not by 'unsafe-inline'.
    const scriptSrc = directives.get("script-src") ?? [];
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    const html = await read(out, "/index.html");
    const inline = [...html.matchAll(/<script>([^<]*)<\/script>/g)].map((m) => m[1] ?? "");
    expect(inline.length).toBeGreaterThan(0);
    for (const text of inline) {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      const b64 = Buffer.from(digest).toString("base64");
      expect(scriptSrc).toContain(`'sha256-${b64}'`);
    }
  });
});

describe("a CSP extension of a directive the defaults lack", () => {
  it("starts from the directive's CSP fallback, so the extension only adds sources", async () => {
    const files = {
      ...FIXTURE,
      "site/site.config.ts": String(FIXTURE["site/site.config.ts"]).replace(
        `csp: { "frame-src": ["https://demo.example.com"] },`,
        `csp: { "script-src-elem": ["https://cdn.example"], "style-src-attr": ["'unsafe-hashes'"] },`,
      ),
    };
    const { out, result } = await build(files);
    expect(result.problems).toEqual([]);
    const csp = (await read(out, "/_headers")).match(/^ {2}Content-Security-Policy: (.*)$/m)?.[1];
    const directives = new Map(
      (csp ?? "").split(/;\s*/).map((d) => {
        const [name, ...values] = d.trim().split(/\s+/);
        return [name, values] as const;
      }),
    );
    const scriptSrc = directives.get("script-src") ?? [];
    expect(scriptSrc.some((s) => s.startsWith("'sha256-"))).toBe(true);
    expect(directives.get("script-src-elem")).toEqual([...scriptSrc, "https://cdn.example"]);
    expect(directives.get("style-src-attr")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "'unsafe-hashes'",
    ]);
  }, 300_000);
});

describe("a statistics script that is no absolute http(s) URL", () => {
  for (const src of ["/stats/script.js", "not a url", "ftp://stats.example.com/script.js"]) {
    it(`is reported as a problem, not thrown: ${src}`, async () => {
      const files = {
        ...FIXTURE,
        "site/site.config.ts": String(FIXTURE["site/site.config.ts"]).replace(
          `src: "https://stats.example.com/script.js"`,
          `src: ${JSON.stringify(src)}`,
        ),
      };
      const { result } = await build(files);
      expect(result.problems).toEqual([
        {
          page: "site.config.ts",
          message: `analytics.src must be an absolute http(s) URL: ${src}`,
        },
      ]);
    }, 300_000);
  }
});

describe("a preview build", () => {
  let out: FilesApi;
  beforeAll(async () => {
    ({ out } = await build(FIXTURE, true));
  }, 300_000);

  it("is marked noindex three ways: meta, X-Robots-Tag and Disallow: /", async () => {
    for (const path of ["/index.html", "/guide/index.html", "/tags/index.html"]) {
      expect(await read(out, path)).toContain('<meta name="robots" content="noindex, nofollow"/>');
    }
    expect(await read(out, "/_headers")).toContain("  X-Robots-Tag: noindex\n");
    expect(await read(out, "/robots.txt")).toBe("User-agent: *\nDisallow: /\n");
  });
});

describe("tags", () => {
  it("reports a tag the site does not declare as a problem", async () => {
    const files = {
      ...FIXTURE,
      "site/pages/guide.md": String(FIXTURE["site/pages/guide.md"]).replace(
        "tags: [cells, guides]",
        "tags: [cells, guide]",
      ),
    };
    const { result } = await build(files);
    expect(result.problems).toEqual([
      {
        page: "site/pages/guide.md",
        message: 'tag "guide" is not declared in site.config.ts (tags: cells, guides)',
      },
    ]);
  }, 300_000);
});
