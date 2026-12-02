// Seam 1: cells import npm packages bare or as `npm:<name>[@<range>][/<subpath>]` (Observable's
// notation). The fixture packages come from a fake registry (`fake-registry.ts`); the pinned ones
// (React, the runtime) from the package cache as in every build.
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeAll, describe, expect, it } from "vitest";
import { type GenerateResult, generate } from "../src/index.ts";
import { fakeRegistryFetch, fixturePackage } from "./fake-registry.ts";
import { FIXTURE, fixtureFiles } from "./fixture.ts";
import { readText as read } from "./read.ts";
import { seamEnv } from "./seam-env.ts";

const GREET = "@site-generator-fixture/greet";
const registry = fakeRegistryFetch({
  [GREET]: {
    "1.0.0": fixturePackage(GREET, "1.0.0"),
    "1.2.0": fixturePackage(GREET, "1.2.0"),
    "2.0.0": fixturePackage(GREET, "2.0.0"),
  },
});

const page = (title: string, cells: string[]) =>
  [
    `---`,
    `title: ${title}`,
    `description: ${title}.`,
    `tags: [cells]`,
    `---`,
    ``,
    `# ${title}`,
    ``,
    ...cells.flatMap((c) => ["```js", c, "```", ""]),
  ].join("\n");

async function build(pages: Record<string, string>) {
  const out = new MemFilesApi();
  const result = await generate({
    source: await fixtureFiles({ ...FIXTURE, ...pages }),
    out,
    theme: seamEnv.theme,
    cache: seamEnv.cache,
    esbuild: seamEnv.esbuild,
    fetch: registry,
  });
  return { out, result };
}

/** The page's script and every chunk it imports, joined. */
async function scriptOf(out: MemFilesApi, slug: string): Promise<string> {
  const html = await read(out, `/${slug ? `${slug}/` : ""}index.html`);
  const src = html.match(/<script type="module" src="(\/_assets\/[^"]+\.js)"/)?.[1];
  expect(src).toBeDefined();
  const seen = new Set<string>();
  const parts: string[] = [];
  const visit = async (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    const code = await read(out, path);
    parts.push(code);
    for (const m of code.matchAll(/["']\.\/([\w.-]+\.js)["']/g)) await visit(`/_assets/${m[1]}`);
  };
  await visit(src!);
  return parts.join("\n");
}

describe("cells importing npm packages", () => {
  let out: MemFilesApi;
  let result: GenerateResult;

  beforeAll(async () => {
    ({ out, result } = await build({
      "site/pages/latest.md": page("Latest", [
        `import greet, { named } from "npm:${GREET}"`,
        `display(greet + named)`,
      ]),
      "site/pages/ranged.md": page("Ranged", [
        `import * as g from "npm:${GREET}@^1"`,
        `display(g.default + g.named)`,
      ]),
      "site/pages/plot.md": page("Plot", [
        `import * as Plot from "npm:@observablehq/plot"`,
        `display(typeof Plot.plot)`,
      ]),
    }));
  }, 300_000);

  it("builds them", () => {
    expect(result.problems).toEqual([]);
  });

  it("takes the latest version of `npm:<name>`, default and named imports alike", async () => {
    const code = await scriptOf(out, "latest");
    expect(code).toContain(`default of ${GREET}@2.0.0`);
    expect(code).toContain(`named of ${GREET}@2.0.0`);
  });

  it("takes the highest version matching the range of `npm:<name>@<range>`", async () => {
    const code = await scriptOf(out, "ranged");
    expect(code).toContain(`default of ${GREET}@1.2.0`);
    expect(code).toContain(`named of ${GREET}@1.2.0`);
    expect(code).not.toContain(`${GREET}@2.0.0`);
  });
});

describe("a cell importing what cannot be resolved", () => {
  it("is a problem naming the page and the specifier", async () => {
    const { result } = await build({
      "site/pages/broken.md": page("Broken", [
        `import x from "npm:@site-generator-fixture/absent"`,
      ]),
    });
    expect(result.problems).toEqual([
      {
        page: "site/pages/broken.md",
        message: expect.stringMatching(
          /^cannot resolve import "npm:@site-generator-fixture\/absent": .*404/,
        ),
      },
    ]);
  }, 300_000);
});

describe("a cell asking a pinned package at another range", () => {
  it("keeps the pin and is a problem naming the page, the import and the pin", async () => {
    const { result } = await build({
      "site/pages/old-react.md": page("Old React", [`import React from "npm:react@17"`]),
      "site/pages/same-react.md": page("Same React", [`import React from "npm:react@^19"`]),
    });
    expect(result.problems).toEqual([
      {
        page: "site/pages/old-react.md",
        message: `import "npm:react@17": react is pinned to 19.3.1 for the whole site`,
      },
    ]);
  }, 300_000);
});
