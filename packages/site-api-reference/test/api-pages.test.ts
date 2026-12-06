// TypeDoc JSON of a fixture workspace package in, API reference page models out.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ApiPage, apiPages } from "../src/index.ts";
import { runTypedoc } from "../src/typedoc.ts";
import { writeFixture } from "./fixture.ts";

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

async function pagesOf(changes?: Record<string, string>): Promise<ApiPage[]> {
  const dir = writeFixture(changes);
  dirs.push(dir);
  return apiPages(await runTypedoc(dir), { base: "api/shapes" });
}

describe("apiPages() over a fixture package", () => {
  let pages: ApiPage[];
  beforeAll(async () => {
    pages = await pagesOf();
  }, 120_000);

  it("starts with the package README as the introduction", () => {
    const first = pages[0]!;
    expect(first.slug).toBe("api/shapes");
    expect(first.title).toBe("@fixture/shapes");
    expect(first.kind).toBe("package");
    expect(first.html).toContain("Geometry for the fixture.");
  });

  it("gives every exported function, class, interface and type a page", () => {
    expect(pages.slice(1).map((p) => [p.slug, p.kind])).toEqual([
      ["api/shapes/canvas", "class"],
      ["api/shapes/circle", "interface"],
      ["api/shapes/rect", "interface"],
      ["api/shapes/shape", "type"],
      ["api/shapes/area", "function"],
    ]);
  });

  it("shows signatures, comments and links between the package's pages", () => {
    const area = pages.find((p) => p.title === "area")!.html;
    expect(area).toContain("The area of a shape.");
    expect(area).toMatch(/area\(shape: <a href="\/api\/shapes\/shape\/">Shape<\/a>\): number/);
    expect(area).toContain('<a href="/api/shapes/circle/"><code>Circle</code></a>');
    const circle = pages.find((p) => p.title === "Circle")!.html;
    expect(circle).toContain("radius");
    expect(circle).toContain("Distance from the centre to the edge.");
    const canvas = pages.find((p) => p.title === "Canvas")!.html;
    expect(canvas).toContain("add(shape: ");
    expect(canvas).toContain("Adds a shape and returns the canvas.");
  });
});

it("changes the page when an exported signature changes", async () => {
  const before = (await pagesOf()).find((p) => p.title === "area")!.html;
  const after = (
    await pagesOf({
      "src/index.ts": [
        `import type { Shape } from "./shapes.ts";`,
        `export * from "./shapes.ts";`,
        `/** The area of a shape, scaled. */`,
        `export function area(shape: Shape, scale?: number): number {`,
        `  return (scale ?? 1) * (shape.kind === "circle" ? shape.radius : shape.width);`,
        `}`,
      ].join("\n"),
    })
  ).find((p) => p.title === "area")!.html;
  expect(before).toContain("): number</code>");
  expect(before).not.toContain("scale");
  expect(after).toMatch(/area\(shape: <a [^>]+>Shape<\/a>, scale\?: number\): number/);
}, 120_000);

it("fails on a package that does not type-check", async () => {
  await expect(pagesOf({ "src/index.ts": "export const x: Missing = 1;\n" })).rejects.toThrow(
    /Cannot find name 'Missing'/,
  );
}, 120_000);

it("ignores type errors inside a dependency's sources, which the `source` condition reaches", async () => {
  const dep = (file: string) => `node_modules/@fixture/dep/${file}`;
  const pages = await pagesOf({
    [dep("package.json")]: JSON.stringify({
      name: "@fixture/dep",
      version: "1.0.0",
      type: "module",
      exports: { ".": { source: "./src/index.ts", default: "./dist/index.js" } },
    }),
    // A dependency that ships TypeScript sources whose own imports are not typed here.
    [dep("src/index.ts")]: [
      `import untyped from "untyped-lib";`,
      `export const scale: number = untyped.factor;`,
      ``,
    ].join("\n"),
    "src/index.ts": [
      `import { scale } from "@fixture/dep";`,
      `export * from "./shapes.ts";`,
      `/** Twice the scale. */`,
      `export const twice = (): number => scale * 2;`,
    ].join("\n"),
  });
  expect(pages.map((p) => p.title)).toContain("twice");
}, 120_000);

it("still fails on a type error in the package's own sources next to such a dependency", async () => {
  await expect(
    pagesOf({
      "node_modules/@fixture/dep/package.json": JSON.stringify({
        name: "@fixture/dep",
        exports: { ".": { source: "./src/index.ts" } },
      }),
      "node_modules/@fixture/dep/src/index.ts": `import u from "untyped-lib";\nexport const s: number = u;\n`,
      "src/index.ts": `import { s } from "@fixture/dep";\nexport const x: Missing = s;\n`,
    }),
  ).rejects.toThrow(/Cannot find name 'Missing'/);
}, 120_000);

it("introduces the package with its own README and name inside a repository with another", async () => {
  // A monorepo: a git checkout whose root has its own package.json and README.
  const root = writeFixture({
    "package.json": JSON.stringify({ name: "@fixture/monorepo", private: true }),
    "README.md": "# The monorepo\n\nNot the package.\n",
  });
  dirs.push(root);
  const pkg = writeFixture();
  dirs.push(pkg);
  const { cpSync } = await import("node:fs");
  cpSync(pkg, join(root, "packages/shapes"), { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: root });
  const pages = apiPages(await runTypedoc(join(root, "packages/shapes")), { base: "api/shapes" });
  expect(pages[0]?.title).toBe("@fixture/shapes");
  expect(pages[0]?.html).toContain("Geometry for the fixture");
  expect(pages[0]?.html).not.toContain("The monorepo");
}, 120_000);

it("hands the README's links to the package's files to `fileLink`, with the page they are on", async () => {
  const dir = writeFixture({
    "README.md":
      "# Shapes\n\nRead [the guide](docs/guide.md#install) and [the code](./src/index.ts); [npm](https://www.npmjs.com/).\n\n" +
      '<p><a href="docs/guide.md">guide</a> <img src="docs/logo.png" alt="logo"></p>\n',
    "docs/guide.md": "# Guide\n\n## Install\n",
    "docs/logo.png": "png",
  });
  dirs.push(dir);
  const project = await runTypedoc(dir);
  const linked = apiPages(project, {
    base: "api/shapes",
    fileLink: (file, page) => `/files/${file}?from=${page}`,
  })[0]?.html;
  expect(linked).toContain('<a href="/files/docs/guide.md?from=api/shapes#install">the guide</a>');
  expect(linked).toContain('<a href="/files/src/index.ts?from=api/shapes">the code</a>');
  expect(linked).toContain('<a href="https://www.npmjs.com/">npm</a>');
  // Raw HTML in the README is shown as text, as written.
  expect(linked).toContain("&lt;a href=&quot;docs/guide.md&quot;&gt;");
  expect(linked).toContain("&lt;img src=&quot;docs/logo.png&quot;");
  // Without it, as written.
  expect(apiPages(project, { base: "api/shapes" })[0]?.html).toContain(
    '<a href="docs/guide.md#install">the guide</a>',
  );
}, 120_000);
