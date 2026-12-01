// Seam 1 over the prototype's demo project: live cells with workspace packages and site
// components, data files and loaders, snippets, repository files, navigation and redirects, and
// the problems a broken `site/` folder reports.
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
import { demoFiles } from "./demo-fixture.ts";
import { fixtureFiles } from "./fixture.ts";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const themeDir = dirname(require.resolve("@statewalker/site-theme/package.json"));
const cacheDir = join(here, "../node_modules/.cache/site-generator-packages");
mkdirSync(cacheDir, { recursive: true });

const read = async (files: FilesApi, path: string) => {
  const parts: Uint8Array[] = [];
  for await (const c of files.read(path)) parts.push(c);
  return new TextDecoder().decode(Buffer.concat(parts));
};

async function build(files: Record<string, string>, out: FilesApi = new MemFilesApi()) {
  return generate({
    source: await fixtureFiles(files),
    out,
    theme: new NodeFilesApi({ rootDir: themeDir }),
    cache: new NodeFilesApi({ rootDir: cacheDir }),
    esbuild,
  });
}

/** The page's cell module, as linked from its HTML. */
async function cellModule(out: FilesApi, html: string): Promise<string> {
  const src = html.match(/<script type="module" src="(\/_assets\/[^"]+\.js)"/)?.[1];
  expect(src).toBeDefined();
  return read(out, src!);
}

describe("the demo project", () => {
  const out = new MemFilesApi();
  let result: GenerateResult;

  beforeAll(async () => {
    result = await build(demoFiles(), out);
  }, 300_000);

  it("builds with no problems", () => {
    expect(result.problems).toEqual([]);
  });

  it("writes the site's pages and the repository files' pages", async () => {
    for (const path of [
      "/index.html",
      "/guide/getting-started/index.html",
      "/guide/live-cells/index.html",
      "/guide/data/index.html",
      "/readme/index.html",
      "/glossary/index.html",
      "/changelog/index.html",
    ]) {
      expect(await out.exists(path), path).toBe(true);
    }
    expect(await read(out, "/readme/index.html")).toContain("pnpm add @demo/greeter");
    expect(await read(out, "/glossary/index.html")).toContain("<strong>Greeting</strong>");
    expect(await read(out, "/changelog/index.html")).toContain("First version");
    const build = JSON.parse(await read(out, "/build.json"));
    expect(build.pages.find((p: { slug: string }) => p.slug === "readme").source).toBe("README.md");
  });

  it("cuts snippets from the region of the named file", async () => {
    const html = await read(out, "/guide/getting-started/index.html");
    const snippet = html.match(/<figure class="snippet">[\s\S]*?<\/figure>/)?.[0] ?? "";
    expect(snippet).toContain("<figcaption>packages/greeter/src/index.ts</figcaption>");
    expect(snippet).toContain("export function greet(name: string): string {");
    expect(snippet).not.toContain("#region");
    expect(snippet).not.toContain("fibonacci");
  });

  it("bundles js, ts, jsx and tsx cells with the workspace package and the site component", async () => {
    const page = result.pages.find((p) => p.slug === "guide/live-cells");
    expect(new Set(page?.cells.map((c) => c.mode))).toEqual(new Set(["js", "ts", "jsx", "tsx"]));
    const code = await cellModule(out, await read(out, "/guide/live-cells/index.html"));
    expect(code).toContain("Hello, "); // greet() from packages/greeter, not npm
    expect(code).toContain("data-testid"); // the site's Counter component
    expect(code).not.toMatch(/from\s*["']https?:|import\(\s*["']https?:/);
  });

  it("copies static data files and writes each loader's result", async () => {
    expect(await read(out, "/data/sales.csv")).toBe(demoFiles()["site/data/sales.csv"]);
    const stats = JSON.parse(await read(out, "/data/build-stats.json"));
    expect(stats.fib10).toEqual([0, 1, 1, 2, 3, 5, 8, 13, 21, 34]);
    expect(await out.exists("/data/build-stats.json.ts")).toBe(false);
  });

  it("builds the navigation from nav, groups included", async () => {
    const html = await read(out, "/guide/data/index.html");
    const nav = html.match(/<nav[^>]*aria-label="Site"[\s\S]*?<\/nav>/)?.[0] ?? "";
    const links = [...nav.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
    expect(links).toEqual([
      "/",
      "/guide/getting-started/",
      "/guide/live-cells/",
      "/guide/data/",
      "/readme/",
      "/glossary/",
      "/changelog/",
    ]);
    expect(nav).toContain(">Guide</span>");
    expect(nav).toContain(">README</a>");
  });

  it("compiles the classes of site components and applies the token override", async () => {
    const html = await read(out, "/index.html");
    const href = html.match(/<link rel="stylesheet" href="(\/_assets\/site-[0-9a-f]+\.css)"/)?.[1];
    const css = await read(out, href!);
    expect(css).toContain(".gap-3"); // used only by site/components/Counter.tsx
    expect(css).toContain("oklch(0.55 0.17 160)"); // site/theme/overrides.css
  });

  it("writes the config's redirects to _redirects", async () => {
    expect(await read(out, "/_redirects")).toBe(
      "/docs/* /guide/getting-started/ 301\n/old-home / 301\n",
    );
  });
});

describe("pages the navigation does not list", () => {
  it("follow the listed ones in folder order", async () => {
    const out = new MemFilesApi();
    const page = (title: string) => `---\ntitle: ${title}\n---\n\n# ${title}\n`;
    const { problems } = await build(
      demoFiles({
        "site/pages/zeta.md": page("Zeta"),
        "site/pages/extra/two.md": page("Two"),
        "site/pages/extra/one.md": page("One"),
        "site/data/build-stats.json.ts": undefined,
      }),
      out,
    );
    expect(problems).toEqual([]);
    const nav = (await read(out, "/index.html")).match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? "";
    const links = [...nav.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
    expect(links.slice(-3)).toEqual(["/extra/one/", "/extra/two/", "/zeta/"]);
  }, 300_000);
});

describe("snippets", () => {
  it("show the file region byte for byte, blank lines and markdown-looking lines included", async () => {
    const out = new MemFilesApi();
    const script = [
      "#!/bin/sh",
      "# #region setup",
      "set -e",
      "",
      "# Install the tools",
      "npm install",
      "",
      "- not a list",
      "# #endregion",
      "",
    ].join("\n");
    const page = ["# Snippet", "", '```sh src="snip.sh#setup"', "```", "", "After."].join("\n");
    const { problems } = await build(
      demoFiles({ "snip.sh": script, "site/pages/snip.md": `${page}\n` }),
      out,
    );
    expect(problems).toEqual([]);
    const html = await read(out, "/snip/index.html");
    expect(html).toContain(
      '<pre><code class="language-sh">set -e\n\n# Install the tools\nnpm install\n\n- not a list</code></pre>',
    );
    expect(html).toContain("<p>After.</p>");
  }, 300_000);
});

describe("a broken site/ folder reports problems", () => {
  const page = "site/pages/guide/getting-started.md";
  const original = demoFiles()[page]!;
  const messages = async (changes: Record<string, string | undefined>) =>
    (await build(demoFiles(changes))).problems.map((p) => `${p.page}: ${p.message}`);

  it("a snippet naming a missing file", async () => {
    const text = original.replace("packages/greeter/src/index.ts#greet", "packages/gone.ts#greet");
    expect(await messages({ [page]: text })).toEqual([
      `${page}: snippet file not found: packages/gone.ts`,
    ]);
  }, 300_000);

  it("a snippet naming a missing region", async () => {
    const text = original.replace("index.ts#greet", "index.ts#farewell");
    expect(await messages({ [page]: text })).toEqual([
      `${page}: snippet region not found: packages/greeter/src/index.ts#farewell`,
    ]);
  }, 300_000);

  it("a cell with a syntax error", async () => {
    const text = original.replace('greet("site generator")', 'greet("site generator"');
    const found = await messages({ [page]: text });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(new RegExp(`^${page}: cell \\d+ \\(ts\\): `));
  }, 300_000);

  it("a nav entry naming no page", async () => {
    const config = demoFiles()["site/site.config.ts"]!.replace(
      '{ page: "guide/data" }',
      '{ page: "guide/data" }, { page: "guide/missing" }',
    );
    expect(await messages({ "site/site.config.ts": config })).toEqual([
      "site.config.ts: nav entry names no page: guide/missing",
    ]);
  }, 300_000);

  it("a package entry that does not exist", async () => {
    expect(await messages({ "packages/greeter/src/index.ts": undefined })).toContain(
      "site.config.ts: package @demo/greeter: packages/greeter/src/index.ts not found",
    );
  }, 300_000);

  it("a data loader that throws", async () => {
    const loader = 'export default function () {\n  throw new Error("no data today");\n}\n';
    expect(await messages({ "site/data/build-stats.json.ts": loader })).toEqual([
      "site/data/build-stats.json.ts: data loader failed: no data today",
    ]);
  }, 300_000);
});
