import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { oneLineHtml } from "../src/generators/api.ts";
import { rewriteHtmlLinks, rewriteLink } from "../src/links.ts";

const repo = mkdtempSync(join(tmpdir(), "site-astro-links-"));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
for (const f of ["README.md", "docs/guide.md", "docs/a b.md", "src/x.ts", "pkg/README.md"]) {
  mkdirSync(join(repo, f, ".."), { recursive: true });
  writeFileSync(join(repo, f), "x");
}
const targets = {
  pages: new Map([
    [join(repo, "README.md"), "/"],
    [join(repo, "docs/guide.md"), "/docs/guide/"],
    [join(repo, "docs/a b.md"), "/docs/a-b/"],
    [join(repo, "pkg/README.md"), "/pkg/"],
  ]),
  repoRoot: repo,
  blobBase: "https://github.com/o/r/blob/main/",
};
const from = join(repo, "docs/guide.md");

describe("a relative link in repository Markdown", () => {
  it("goes to the page its file became, keeping the fragment and query", () => {
    expect(rewriteLink("../README.md", from, targets)).toBe("/");
    expect(rewriteLink("guide.md#install", from, targets)).toBe("/docs/guide/#install");
    expect(rewriteLink("./a%20b.md?x=1", from, targets)).toBe("/docs/a-b/?x=1");
    // A folder or a file named without its extension, as GitHub resolves them.
    expect(rewriteLink("../pkg", from, targets)).toBe("/pkg/");
    expect(rewriteLink("../pkg/", from, targets)).toBe("/pkg/");
    expect(rewriteLink("guide", from, targets)).toBe("/docs/guide/");
  });

  it("goes to GitHub for a repository file that is no page", () => {
    expect(rewriteLink("../src/x.ts#L3", from, targets)).toBe(
      "https://github.com/o/r/blob/main/src/x.ts#L3",
    );
    expect(rewriteLink("../src", from, targets)).toBe("https://github.com/o/r/tree/main/src");
  });

  it("stays as written otherwise", () => {
    for (const url of [
      "https://x.org/a.md",
      "mailto:a@b.c",
      "/abs/",
      "#here",
      "//cdn/x",
      "../missing.md",
    ])
      expect(rewriteLink(url, from, targets)).toBeUndefined();
    // Outside the repository, or with no repository named, nothing goes to GitHub.
    expect(rewriteLink("../../outside.md", from, targets)).toBeUndefined();
    expect(rewriteLink("../src/x.ts", from, { ...targets, blobBase: undefined })).toBeUndefined();
  });
});

describe("relative links in raw HTML", () => {
  it("go where the same Markdown links would, other attributes and links untouched", () => {
    expect(
      rewriteHtmlLinks(
        '<p><a class="x" href="../README.md">home</a> <a href="../src/x.ts#L3">x</a> <a href="https://x.org/">out</a> <img src="../src/x.ts"></p>',
        from,
        targets,
      ),
    ).toBe(
      '<p><a class="x" href="/">home</a> <a href="https://github.com/o/r/blob/main/src/x.ts#L3">x</a> <a href="https://x.org/">out</a> <img src="../src/x.ts"></p>',
    );
  });

  it("reads character references in the attribute, and writes them back", () => {
    expect(rewriteHtmlLinks('<a href="guide.md?a=1&amp;b=2">g</a>', from, targets)).toBe(
      '<a href="/docs/guide/?a=1&amp;b=2">g</a>',
    );
  });
});

describe("an API page's HTML in Markdown", () => {
  it("is one line, with code blocks' newlines kept as character references", () => {
    expect(oneLineHtml("<h2>A</h2>\n\n<p>b\nc</p>\n<pre><code>x\n\ny</code></pre>\n")).toBe(
      '<h2>A</h2> <p>b c</p> <pre tabindex="0"><code>x&#10;&#10;y</code></pre>',
    );
  });

  it("lets a keyboard reach each code block, which scrolls (statewalker/statewalker-root#600)", () => {
    expect(oneLineHtml('<pre class="api-signature"><code>a</code></pre>')).toBe(
      '<pre tabindex="0" class="api-signature"><code>a</code></pre>',
    );
    expect(oneLineHtml('<pre tabindex="-1"><code>a</code></pre>')).toBe(
      '<pre tabindex="-1"><code>a</code></pre>',
    );
  });
});
