// The static server the runtime checks drive: what it answers for a request, and the headers its
// `_headers` gives a path (the httpeers host's rules).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { headersFor, parseHeaders, serveSite } from "../src/runtime/serve.ts";

function site(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "site-checks-serve-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

describe("serveSite()", () => {
  it("answers 400 to a path with a malformed escape and keeps serving", async () => {
    const served = await serveSite(site({ "index.html": "<p>hi</p>" }));
    try {
      expect((await fetch(`${served.origin}/a%E0.png`)).status).toBe(400);
      expect((await fetch(`${served.origin}/`)).status).toBe(200);
    } finally {
      await served.close();
    }
  });

  it("answers 500 when a `_headers` value cannot be sent, and keeps serving", async () => {
    const served = await serveSite(
      site({
        "index.html": "<p>hi</p>",
        "bad.html": "<p>bad</p>",
        _headers: "/bad.html\n  X-Bad: ☃\n",
      }),
    );
    try {
      expect((await fetch(`${served.origin}/bad.html`)).status).toBe(500);
      expect((await fetch(`${served.origin}/`)).status).toBe(200);
    } finally {
      await served.close();
    }
  });
});

describe("headersFor(): `_headers` applied as the httpeers host applies it", () => {
  const apply = (text: string, path: string, base: Record<string, string> = {}) =>
    headersFor(parseHeaders(text), path, base);

  it("enforces every matching rule's CSP, joined in file order", () => {
    const text = [
      "/*",
      "  Content-Security-Policy: default-src 'self'",
      "/guide/*",
      "  content-security-policy: frame-ancestors 'none'",
    ].join("\n");
    expect(apply(text, "/guide/x/")).toEqual({
      "Content-Security-Policy": "default-src 'self', frame-ancestors 'none'",
    });
  });

  it("removes a header named with `! Name`, the server's own and earlier rules' alike", () => {
    const text = [
      "/*",
      "  X-Frame-Options: DENY",
      "/open/*",
      "  ! x-frame-options",
      "  ! Content-Type",
    ].join("\n");
    expect(apply(text, "/open/a.html", { "Content-Type": "text/html" })).toEqual({});
    expect(apply(text, "/a.html", { "Content-Type": "text/html" })).toEqual({
      "Content-Type": "text/html",
      "X-Frame-Options": "DENY",
    });
  });

  it("fills `:name` placeholders and the `*` splat into values", () => {
    const text = [
      "/blog/:slug/",
      "  X-Slug: :slug",
      "/docs/*",
      "  Link: </assets/:splat>; rel=preload",
    ].join("\n");
    expect(apply(text, "/blog/hello/")).toEqual({ "X-Slug": "hello" });
    expect(apply(text, "/docs/a/b.css")).toEqual({ Link: "</assets/a/b.css>; rel=preload" });
  });
});
