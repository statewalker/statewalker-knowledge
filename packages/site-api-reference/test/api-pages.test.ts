// TypeDoc JSON of a fixture workspace package in, API reference page models out.
import { rmSync } from "node:fs";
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
