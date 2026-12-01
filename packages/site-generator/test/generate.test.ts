// Seam 1: generate() over in-memory FilesApi projects; assertions on the files it writes.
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

describe("generate() over an in-memory project", () => {
  const out = new MemFilesApi();
  let result: GenerateResult;

  beforeAll(async () => {
    result = await generate({
      source: await fixtureFiles(),
      out,
      theme: new NodeFilesApi({ rootDir: themeDir }),
      cache: new NodeFilesApi({ rootDir: cacheDir }),
      esbuild,
    });
  }, 300_000);

  it("reports no problems", () => {
    expect(result.problems).toEqual([]);
  });

  it("writes the page HTML, rendered by the theme from the config and the page", async () => {
    const html = await read(out, "/index.html");
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<title>Tracer site</title>");
    expect(html).toContain('<link rel="canonical" href="https://tracer.example.com/"/>');
    expect(html).toContain("Hello from the tracer");
    expect(html).toMatch(/<div id="cell-\d+" class="cell" data-mode="js"><\/div>/);
  });

  it("writes the page's cell module and links it from the page", async () => {
    const html = await read(out, "/index.html");
    const src = html.match(/<script type="module" src="(\/_assets\/index-[0-9a-f]+\.js)"/)?.[1];
    expect(src).toBeDefined();
    const code = await read(out, src!);
    expect(code).toContain("The answer is");
    expect(code).not.toMatch(/from\s*["']https?:/);
  });

  it("writes the CSS with the theme's light and dark tokens and the classes used", async () => {
    const html = await read(out, "/index.html");
    const href = html.match(/<link rel="stylesheet" href="(\/_assets\/site-[0-9a-f]+\.css)"/)?.[1];
    expect(href).toBeDefined();
    const css = await read(out, href!);
    expect(css).toMatch(/:root\s*{[^}]*--background:/);
    expect(css).toMatch(/\.dark\s*{[^}]*--background:/);
    expect(css).toContain(".font-semibold");
    expect(css).not.toContain(".bg-red-500");
  });

  it("writes build.json listing the pages and their cells", async () => {
    const build = JSON.parse(await read(out, "/build.json"));
    expect(build.pages).toHaveLength(2);
    const home = build.pages.find((p: { slug: string }) => p.slug === "");
    expect(home).toMatchObject({
      slug: "",
      title: "Home",
      source: "site/pages/index.md",
    });
    expect(home.cells).toHaveLength(1);
    expect(home.cells[0].mode).toBe("js");
  });
});

describe("generate() with static checks", () => {
  it("runs them on the project and its config, and builds nothing when they report problems", async () => {
    const out = new MemFilesApi();
    const seen: string[] = [];
    const result = await generate({
      source: await fixtureFiles(),
      out,
      theme: new NodeFilesApi({ rootDir: themeDir }),
      cache: new NodeFilesApi({ rootDir: cacheDir }),
      esbuild,
      check: async ({ files, config }) => {
        seen.push(config.title, String(await files.exists("/site/pages/index.md")));
        return [{ page: "site/pages/index.md", message: "missing snippet" }];
      },
    });
    expect(seen).toEqual(["Tracer site", "true"]);
    expect(result.problems).toEqual([{ page: "site/pages/index.md", message: "missing snippet" }]);
    expect(await out.exists("/index.html")).toBe(false);
    expect(await out.exists("/build.json")).toBe(false);
  }, 300_000);
});
