// Seam 1 over the prototype's demo project: live cells with workspace packages and site
// components, data files and loaders, snippets, repository files, navigation and redirects, and
// the problems a broken `site/` folder reports.
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeAll, describe, expect, it } from "vitest";
import { type GenerateResult, generate } from "../src/index.ts";
import { demoFiles } from "./demo-fixture.ts";
import { FIXTURE, fixtureFiles } from "./fixture.ts";
import { readText as read } from "./read.ts";
import { seamEnv } from "./seam-env.ts";

/** A string literal of @observablehq/runtime, which every page with cells runs. */
const RUNTIME_MARKER = "circular definition";

async function build(
  files: Record<string, string | Uint8Array>,
  out: FilesApi = new MemFilesApi(),
) {
  return generate({
    source: await fixtureFiles(files),
    out,
    theme: seamEnv.theme,
    cache: seamEnv.cache,
    esbuild: seamEnv.esbuild,
  });
}

/** The page's cell module, as linked from its HTML, with the shared chunks it imports. */
async function cellModule(out: FilesApi, html: string): Promise<string> {
  const src = html.match(/<script type="module" src="(\/_assets\/[^"]+\.js)"/)?.[1];
  expect(src).toBeDefined();
  const seen = new Set<string>();
  const load = async (path: string): Promise<string> => {
    if (seen.has(path)) return "";
    seen.add(path);
    const code = await read(out, path);
    const chunks = [...code.matchAll(/["']\.\/(chunk-[\w-]+\.js)["']/g)].map((m) => m[1]);
    return [code, ...(await Promise.all(chunks.map((c) => load(`/_assets/${c}`))))].join("\n");
  };
  return load(src!);
}

/** The JavaScript files the build wrote, by name, with their sizes in bytes. */
async function scripts(out: FilesApi): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  for await (const e of out.list("/_assets")) {
    if (!e.name.endsWith(".js")) continue;
    sizes.set(e.name, new TextEncoder().encode(await read(out, `/_assets/${e.name}`)).length);
  }
  return sizes;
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
    // The source path is code: the preset's root-term links never reach it.
    expect(snippet).toContain(
      "<figcaption><code>packages/greeter/src/index.ts</code></figcaption>",
    );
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

  it("puts the code the page modules share in chunks, written once for the whole site", async () => {
    const sizes = await scripts(out);
    const chunks = [...sizes.keys()].filter((n) => /^chunk-[\w-]+\.js$/.test(n));
    console.log(
      `demo JavaScript: ${sizes.size} files, ${[...sizes.values()].reduce((a, b) => a + b, 0)} bytes`,
      Object.fromEntries(sizes),
    );
    expect(chunks.length).toBeGreaterThan(0);
    // Every page with cells runs notebook-kit's runtime: its code is in one file, not in each page's.
    const pages = [
      "/index.html",
      "/guide/getting-started/index.html",
      "/guide/live-cells/index.html",
      "/guide/data/index.html",
    ];
    const entries = new Set<string>();
    for (const page of pages) {
      const src = (await read(out, page)).match(/<script type="module" src="\/_assets\/([^"]+)"/);
      expect(src, page).not.toBeNull();
      entries.add(src![1]);
    }
    expect(entries.size).toBe(pages.length);
    const runtime: string[] = [];
    for (const name of sizes.keys()) {
      if ((await read(out, `/_assets/${name}`)).includes(RUNTIME_MARKER)) runtime.push(name);
    }
    expect(runtime).toHaveLength(1);
    expect(chunks).toContain(runtime[0]);
    // What a visitor of every page downloads is well below the pages' self-contained bundles.
    const total = [...sizes.values()].reduce((a, b) => a + b, 0);
    let closures = 0;
    for (const page of pages) {
      closures += new TextEncoder().encode(await cellModule(out, await read(out, page))).length;
    }
    expect(total * 2).toBeLessThan(closures);
  });

  it("keeps a class only this site's component uses out of another site's CSS", async () => {
    const css = async (files: FilesApi) => {
      const html = await read(files, "/index.html");
      const href = html.match(/<link rel="stylesheet" href="(\/_assets\/site-[0-9a-f]+\.css)"/);
      return read(files, href![1]);
    };
    const other = new MemFilesApi();
    expect((await build(FIXTURE, other)).problems).toEqual([]);
    expect(await css(out)).toContain(".gap-3"); // site/components/Counter.tsx
    expect(await css(other)).not.toContain(".gap-3");
  }, 300_000);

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

describe("imports in cells", () => {
  const MARK = "site-generator-import:";
  const withCell = (code: string) => ({
    ...FIXTURE,
    "site/pages/imports.md": [`---`, `title: Imports`, `---`, ``, "```js", code, "```", ``].join(
      "\n",
    ),
  });

  it("bundle an import with attributes", async () => {
    const out = new MemFilesApi();
    const result = await build(
      withCell(`import pkg from "react/package.json" with {type: "json"};\ndisplay(pkg.name);`),
      out,
    );
    expect(result.problems).toEqual([]);
    const code = await cellModule(out, await read(out, "/imports/index.html"));
    expect(code).toContain("React is a JavaScript library");
    expect(code).not.toContain(MARK);
  }, 300_000);

  it("give import.meta.resolve the specifier as written", async () => {
    const out = new MemFilesApi();
    const result = await build(
      withCell(`const where = import.meta.resolve("some-module-name");\ndisplay(where);`),
      out,
    );
    expect(result.problems).toEqual([]);
    const code = await cellModule(out, await read(out, "/imports/index.html"));
    expect(code).toContain('"some-module-name"');
    expect(code).not.toContain(MARK);
  }, 300_000);

  it("report an import form they cannot bundle, naming the page", async () => {
    const result = await build(
      withCell(`const options = {with: {}};\nconst m = await import("htl", options);\ndisplay(m);`),
    );
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toMatchObject({ page: "site/pages/imports.md" });
    expect(result.problems[0]!.message).toContain('import("htl", …)');
  }, 300_000);
});
