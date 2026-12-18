import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkLinks, checkLlms, htmlPages } from "../src/check/links.ts";
import { parseSiteConfig } from "../src/site-config.ts";

let root: string | undefined;
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

/** A built site of the given files (path → HTML body). */
function site(files: Record<string, string>): string {
  root = mkdtempSync(join(tmpdir(), "site-astro-links-"));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(
      join(root, path),
      body.startsWith("<") ? `<html><body>${body}</body></html>` : body,
    );
  }
  return root;
}

describe("the built site's pages", () => {
  it("lists every HTML file as the path a browser asks for", () => {
    const dir = site({
      "index.html": "<p>home</p>",
      "guide/index.html": "<p>guide</p>",
      "404.html": "<p>missing</p>",
      "_astro/x.js": "x",
    });
    expect(htmlPages(dir)).toEqual(["/", "/404.html", "/guide/"]);
  });
});

describe("internal links", () => {
  it("passes links to pages, files and anchors that exist", () => {
    const dir = site({
      "index.html": `<a href="/guide/">g</a> <a href="guide/#setup">s</a> <a href="#_top">top</a>
        <a href="/guide">no slash</a> <a href="/file.txt">file</a> <a href="./guide/?q=1#setup">q</a>
        <a href="https://example.com/x">out</a> <a href="mailto:a@b.c">mail</a> <a href="#">self</a>
        <div id="_top"></div>`,
      "guide/index.html": `<h2 id="setup">Setup</h2> <a href="../">up</a> <a href="/#_top">home top</a>`,
      "file.txt": "text",
    });
    expect(checkLinks(dir)).toEqual([]);
  });

  it("reports a link to a missing page with the page that holds it", () => {
    const dir = site({
      "index.html": `<a href="/gone/">gone</a>`,
      "guide/index.html": `<a href="../missing">missing</a>`,
    });
    expect(checkLinks(dir)).toEqual([
      { page: "/", kind: "broken-link", message: "/gone/ (no such page)" },
      { page: "/guide/", kind: "broken-link", message: "../missing (no such page)" },
    ]);
  });

  it("reports an anchor the target page lacks", () => {
    const dir = site({
      "index.html": `<a href="/guide/#nowhere">a</a> <a href="#here">b</a> <a href="#caf%C3%A9">c</a>
        <span id="here"></span> <span id="café"></span>`,
      "guide/index.html": `<h2 id="setup">Setup</h2>`,
    });
    expect(checkLinks(dir)).toEqual([
      { page: "/", kind: "missing-anchor", message: "/guide/#nowhere (no element with that id)" },
    ]);
  });

  it("takes `name` as an anchor only on <a>, not on meta or form fields", () => {
    const dir = site({
      "index.html": `<html><head><meta name="description" content="d"></head><body>
        <input name="q"> <a name="old-style"></a>
        <a href="#description">d</a> <a href="#q">q</a> <a href="#old-style">o</a></body></html>`,
    });
    expect(checkLinks(dir).map((p) => p.message)).toEqual([
      "#description (no element with that id)",
      "#q (no element with that id)",
    ]);
  });
});

describe("llms.txt", () => {
  const config = (llms?: false) =>
    parseSiteConfig({
      title: "T",
      url: "https://t.example.com",
      ...(llms === false ? { llms } : {}),
    });

  it("passes when every link of /llms.txt names a page, file or anchor the build wrote", () => {
    const dir = site({
      "index.html": "<p>home</p>",
      "guide/index.html": `<h2 id="setup">Setup</h2>`,
      "llms.txt": [
        "# T",
        "",
        "Every page: [llms-full.txt](https://t.example.com/llms-full.txt)",
        "",
        "## Pages",
        "",
        "- [Home](https://t.example.com/)",
        "- [Guide](/guide/#setup): with an anchor",
        "- [Elsewhere](https://example.com/x)",
      ].join("\n"),
      "llms-full.txt": "# T\n\n[gone](/gone/) is not checked: pages' own links are.\n",
    });
    expect(checkLlms(dir, config())).toEqual([]);
  });

  it("reports a missing file, and each link of /llms.txt that goes nowhere", () => {
    const dir = site({
      "index.html": "<p>home</p>",
      "guide/index.html": "<p>guide</p>",
      "llms.txt": "# T\n\n- [Gone](https://t.example.com/gone/)\n- [Guide](/guide/#nope)\n",
    });
    expect(checkLlms(dir, config())).toEqual([
      { page: "/llms-full.txt", kind: "llms", message: "missing: the build did not write it" },
      {
        page: "/llms.txt",
        kind: "broken-link",
        message: "https://t.example.com/gone/ (no such page)",
      },
      {
        page: "/llms.txt",
        kind: "missing-anchor",
        message: "/guide/#nope (no element with that id)",
      },
    ]);
  });

  it("checks nothing when site.json says llms: false", () => {
    expect(checkLlms(site({ "index.html": "<p>home</p>" }), config(false))).toEqual([]);
  });
});
