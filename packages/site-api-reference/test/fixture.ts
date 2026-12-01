// A fixture workspace package, written to a temporary folder: README, `exports` map, sources.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const SOURCES: Record<string, string> = {
  "package.json": JSON.stringify(
    {
      name: "@fixture/shapes",
      version: "1.0.0",
      type: "module",
      exports: { ".": "./src/index.ts" },
    },
    null,
    2,
  ),
  "tsconfig.json": JSON.stringify({
    compilerOptions: {
      target: "ES2022",
      module: "Preserve",
      moduleResolution: "Bundler",
      strict: true,
      allowImportingTsExtensions: true,
      noEmit: true,
      types: [],
    },
    include: ["src"],
  }),
  "README.md": "# Shapes\n\nGeometry for the fixture. Start with `area`.\n",
  "src/index.ts": [
    `import type { Shape } from "./shapes.ts";`,
    ``,
    `export * from "./shapes.ts";`,
    ``,
    `/**`,
    ` * The area of a shape.`,
    ` * @param shape The shape to measure; see {@link Circle}.`,
    ` */`,
    `export function area(shape: Shape): number {`,
    `  return shape.kind === "circle" ? Math.PI * shape.radius ** 2 : shape.width * shape.height;`,
    `}`,
    ``,
  ].join("\n"),
  "src/shapes.ts": [
    `/** A circle, centred at the origin. */`,
    `export interface Circle {`,
    `  kind: "circle";`,
    `  /** Distance from the centre to the edge. */`,
    `  radius: number;`,
    `}`,
    ``,
    `export interface Rect {`,
    `  kind: "rect";`,
    `  width: number;`,
    `  height: number;`,
    `}`,
    ``,
    `/** Any shape {@link area} measures. */`,
    `export type Shape = Circle | Rect;`,
    ``,
    `/** Collects shapes. */`,
    `export class Canvas {`,
    `  readonly shapes: Shape[] = [];`,
    `  /** Adds a shape and returns the canvas. */`,
    `  add(shape: Shape): this {`,
    `    this.shapes.push(shape);`,
    `    return this;`,
    `  }`,
    `}`,
    ``,
  ].join("\n"),
};

/** Writes the fixture (with `changes` applied) to a new temporary folder and returns its path. */
export function writeFixture(changes: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "site-api-reference-"));
  for (const [rel, text] of Object.entries({ ...SOURCES, ...changes })) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}
