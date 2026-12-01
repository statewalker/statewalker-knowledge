// Seam 1: a project whose config names a workspace package gets its API reference pages, built
// from TypeDoc JSON (the host runs TypeDoc; here over a copy of the package on disk).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runTypedoc } from "@statewalker/site-api-reference/typedoc";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import * as esbuild from "esbuild-wasm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type GenerateResult, generate } from "../src/index.ts";
import { FIXTURE, fixtureFiles } from "./fixture.ts";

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

const PACKAGE: Record<string, string> = {
  "packages/shapes/package.json": JSON.stringify({
    name: "@fixture/shapes",
    version: "1.0.0",
    type: "module",
    exports: { ".": "./src/index.ts" },
  }),
  "packages/shapes/tsconfig.json": JSON.stringify({
    compilerOptions: { strict: true, module: "Preserve", noEmit: true, types: [] },
    include: ["src"],
  }),
  "packages/shapes/README.md": "# Shapes\n\nGeometry for the fixture.\n",
  "packages/shapes/src/index.ts": [
    `/** A circle. */`,
    `export interface Circle { radius: number }`,
    `/** Any shape. */`,
    `export type Shape = Circle;`,
    `/** Collects shapes. */`,
    `export class Canvas { add(shape: Shape): void {} }`,
    `/** The area of a shape. */`,
    `export function area(shape: Shape): number { return Math.PI * shape.radius ** 2; }`,
    ``,
  ].join("\n"),
};

const CONFIG = [
  `import { defineSite } from "@statewalker/site-generator";`,
  `export default defineSite({`,
  `  title: "API site",`,
  `  api: { "@fixture/shapes": "packages/shapes" },`,
  `  tags: ["cells", "guides"],`,
  `});`,
  ``,
].join("\n");

const disk: string[] = [];
afterAll(() => {
  for (const d of disk) rmSync(d, { recursive: true, force: true });
});

/** The host's TypeDoc runner, over the project's files copied to disk. */
const typedocOver = (files: Record<string, string>) => async (packageDir: string) => {
  const root = mkdtempSync(join(tmpdir(), "site-api-"));
  disk.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return runTypedoc(join(root, packageDir));
};

async function build(pkg: Record<string, string>) {
  const files = { ...FIXTURE, "site/site.config.ts": CONFIG, ...pkg };
  const out = new MemFilesApi();
  const result = await generate({
    source: await fixtureFiles(files),
    out,
    theme: new NodeFilesApi({ rootDir: themeDir }),
    cache: new NodeFilesApi({ rootDir: cacheDir }),
    esbuild,
    typedoc: typedocOver(files),
  });
  return { out, result };
}

describe("API reference pages", () => {
  let out: FilesApi;
  let result: GenerateResult;
  beforeAll(async () => {
    ({ out, result } = await build(PACKAGE));
  }, 300_000);

  it("reports no problems", () => {
    expect(result.problems).toEqual([]);
  });

  it("makes the package README the reference's first page", async () => {
    const html = await read(out, "/api/fixture-shapes/index.html");
    expect(html).toContain("Geometry for the fixture.");
    expect(html).toContain("<title>@fixture/shapes · API site</title>");
  });

  it("writes a page per exported function, class, interface and type", async () => {
    expect(await read(out, "/api/fixture-shapes/area/index.html")).toContain(
      "The area of a shape.",
    );
    expect(await read(out, "/api/fixture-shapes/canvas/index.html")).toContain("Collects shapes.");
    expect(await read(out, "/api/fixture-shapes/circle/index.html")).toContain("radius");
    expect(await read(out, "/api/fixture-shapes/shape/index.html")).toContain("Any shape.");
  });

  it("links the reference from the navigation, README first", async () => {
    const html = await read(out, "/index.html");
    const links = [...html.matchAll(/href="(\/api\/[^"]*)"/g)].map((m) => m[1]);
    expect(links).toEqual([
      "/api/fixture-shapes/",
      "/api/fixture-shapes/canvas/",
      "/api/fixture-shapes/circle/",
      "/api/fixture-shapes/shape/",
      "/api/fixture-shapes/area/",
    ]);
    expect(html).toContain("API reference");
  });

  it("changes the built page when an exported signature changes", async () => {
    const changed = await build({
      ...PACKAGE,
      "packages/shapes/src/index.ts": PACKAGE["packages/shapes/src/index.ts"]!.replace(
        "area(shape: Shape): number",
        "area(shape: Shape, scale: number): number",
      ),
    });
    const before = await read(out, "/api/fixture-shapes/area/index.html");
    const after = await read(changed.out, "/api/fixture-shapes/area/index.html");
    expect(before).toMatch(/area\(shape: <a [^>]+>\w+<\/a>\): number/);
    expect(after).toMatch(/area\(shape: <a [^>]+>\w+<\/a>, scale: number\): number/);
  }, 300_000);
});

it("reports a problem when the config names API packages and the host runs no TypeDoc", async () => {
  const files = { ...FIXTURE, "site/site.config.ts": CONFIG, ...PACKAGE };
  const result = await generate({
    source: await fixtureFiles(files),
    out: new MemFilesApi(),
    theme: new NodeFilesApi({ rootDir: themeDir }),
    cache: new NodeFilesApi({ rootDir: cacheDir }),
    esbuild,
  });
  expect(result.problems).toEqual([
    { page: "site.config.ts", message: "api: @fixture/shapes needs a TypeDoc runner (typedoc)" },
  ]);
}, 300_000);
