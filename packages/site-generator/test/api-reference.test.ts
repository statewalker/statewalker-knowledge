// Seam 1: a project whose config names a workspace package gets its API reference pages, built
// from TypeDoc JSON. The host runs TypeDoc: in Node over a copy on disk, in Chromium through the
// test's Node side (a tab cannot run it).
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeAll, describe, expect, it } from "vitest";
import { type GenerateResult, generate } from "../src/index.ts";
import { FIXTURE, fixtureFiles } from "./fixture.ts";
import { readText as read } from "./read.ts";
import { seamEnv } from "./seam-env.ts";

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

async function build(pkg: Record<string, string>) {
  const files = { ...FIXTURE, "site/site.config.ts": CONFIG, ...pkg };
  const out = new MemFilesApi();
  const result = await generate({
    source: await fixtureFiles(files),
    out,
    theme: seamEnv.theme,
    cache: seamEnv.cache,
    esbuild: seamEnv.esbuild,
    typedoc: seamEnv.typedoc(files),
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
    theme: seamEnv.theme,
    cache: seamEnv.cache,
    esbuild: seamEnv.esbuild,
  });
  expect(result.problems).toEqual([
    { page: "site.config.ts", message: "api: @fixture/shapes needs a TypeDoc runner (typedoc)" },
  ]);
}, 300_000);
