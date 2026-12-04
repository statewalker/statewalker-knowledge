// Seam 1: relative links and media in pages. A page's relative `href`/`src` is resolved against
// the folder of its source file (a `site/pages/` file or a `repoFiles` entry): a Markdown file
// that is a page links to that page, media files are copied into the site, other repository files
// link to the configured `repository`, and a target that does not exist is a problem.
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeAll, describe, expect, it } from "vitest";
import { type GenerateResult, generate } from "../src/index.ts";
import { FIXTURE, fixtureFiles, SOCIAL_CARD } from "./fixture.ts";
import { readBytes, readText } from "./read.ts";
import { seamEnv } from "./seam-env.ts";

const config = (extra: string) =>
  [
    `import { defineSite } from "@statewalker/site-generator";`,
    `export default defineSite({`,
    `  title: "Links",`,
    `  repoFiles: { "docs/architecture.md": "architecture", "docs/services/kv.md": "services/kv" },`,
    extra,
    `});`,
  ].join("\n");

const page = (title: string, body: string) =>
  [`---`, `title: ${title}`, `description: ${title}.`, `---`, ``, body, ``].join("\n");

async function build(files: Record<string, string | Uint8Array>, out: FilesApi) {
  return generate({
    source: await fixtureFiles(files),
    out,
    theme: seamEnv.theme,
    cache: seamEnv.cache,
    esbuild: seamEnv.esbuild,
  });
}

describe("relative links and media", () => {
  const out = new MemFilesApi();
  let result: GenerateResult;

  beforeAll(async () => {
    result = await build(
      {
        "site/site.config.ts": config(
          `  repository: "https://github.com/example/links/blob/main",`,
        ),
        "site/pages/index.md": page(
          "Home",
          [
            `![Logo](./media/logo.png)`,
            ``,
            `See [the guide](guide/intro.md#start) and [the architecture](../../docs/architecture.md).`,
          ].join("\n"),
        ),
        "site/pages/media/logo.png": SOCIAL_CARD,
        "site/pages/guide/intro.md": page(
          "Intro",
          [
            `![Shot](shot.png)`,
            ``,
            `<img src="./shot.png" alt="html">`,
            ``,
            `Back [home](../index.md), [external](https://example.com/x.md), [anchor](#top), [abs](/guide/intro/).`,
          ].join("\n"),
        ),
        "site/pages/guide/shot.png": SOCIAL_CARD,
        "docs/architecture.md": [
          `# Architecture`,
          ``,
          `![Diagram](./img/diagram.svg)`,
          ``,
          `KV is [here](services/kv.md); the code is in [src](../src/index.ts#L3).`,
        ].join("\n"),
        "docs/img/diagram.svg": `<svg xmlns="http://www.w3.org/2000/svg"/>`,
        "docs/services/kv.md": `# KV\n\nUp to [the architecture](../architecture.md).\n`,
        "src/index.ts": `export const x = 1;\n`,
      },
      out,
    );
  }, 300_000);

  it("builds with no problems", () => {
    expect(result.problems).toEqual([]);
  });

  it("links a Markdown file that is a page to that page, keeping the fragment", async () => {
    const home = await readText(out, "/index.html");
    expect(home).toContain(`href="/guide/intro/#start"`);
    expect(home).toContain(`href="/architecture/"`);
    const intro = await readText(out, "/guide/intro/index.html");
    expect(intro).toContain(`href="/"`);
    const kv = await readText(out, "/services/kv/index.html");
    expect(kv).toContain(`href="/architecture/"`);
    expect(await readText(out, "/architecture/index.html")).toContain(`href="/services/kv/"`);
  });

  it("copies media next to pages to the same path and links them absolutely", async () => {
    expect(await readText(out, "/index.html")).toContain(`src="/media/logo.png"`);
    expect(await readBytes(out, "/media/logo.png")).toEqual(SOCIAL_CARD);
    const intro = await readText(out, "/guide/intro/index.html");
    expect(intro).toContain(`src="/guide/shot.png" alt="Shot"`);
    expect(intro).toContain(`src="/guide/shot.png" alt="html"`);
    expect(await readBytes(out, "/guide/shot.png")).toEqual(SOCIAL_CARD);
  });

  it("copies media of repository files under /_media/", async () => {
    expect(await readText(out, "/architecture/index.html")).toContain(
      `src="/_media/docs/img/diagram.svg"`,
    );
    expect(await readText(out, "/_media/docs/img/diagram.svg")).toContain("<svg");
  });

  it("links other repository files to the repository", async () => {
    expect(await readText(out, "/architecture/index.html")).toContain(
      `href="https://github.com/example/links/blob/main/src/index.ts#L3"`,
    );
  });

  it("leaves absolute, external and fragment links alone", async () => {
    const intro = await readText(out, "/guide/intro/index.html");
    expect(intro).toContain(`href="https://example.com/x.md"`);
    expect(intro).toContain(`href="#top"`);
    expect(intro).toContain(`href="/guide/intro/"`);
  });
});

describe("relative links that cannot be resolved", () => {
  it("a missing target, and a repository file with no repository configured", async () => {
    const { problems } = await build(
      {
        ...FIXTURE,
        "site/site.config.ts": config(""),
        "site/pages/guide.md": page(
          "Guide",
          `![Gone](./gone.png) and [the source](../../src/index.ts).`,
        ),
        "docs/architecture.md": `# Architecture\n\n[Missing](./nope.md)\n`,
        "docs/services/kv.md": `# KV\n`,
        "src/index.ts": `export const x = 1;\n`,
      },
      new MemFilesApi(),
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        { page: "site/pages/guide.md", message: "broken link: ./gone.png" },
        {
          page: "site/pages/guide.md",
          message:
            "link to a repository file that is not a page: ../../src/index.ts (set `repository` in site.config.ts)",
        },
        { page: "docs/architecture.md", message: "broken link: ./nope.md" },
      ]),
    );
  });
});

describe("relative links to folders", () => {
  it("a folder with a page's index.md links to that page; a folder without one is broken", async () => {
    const out = new MemFilesApi();
    const { problems } = await build(
      {
        ...FIXTURE,
        "site/site.config.ts": config(`  tags: ["cells", "guides"],`),
        "site/pages/index.md": page("Home", `See [the manual](manual/#top) and [assets](assets/).`),
        "site/pages/manual/index.md": page("Manual", `The manual.`),
        "site/pages/assets/logo.png": "png",
        "docs/architecture.md": `# Architecture\n`,
        "docs/services/kv.md": `# KV\n`,
      },
      out,
    );
    expect(problems.filter((p) => p.message.includes("link"))).toEqual([
      { page: "site/pages/index.md", message: "broken link: assets/" },
    ]);
  });

  it("rewrites the folder link to the page URL", async () => {
    const out = new MemFilesApi();
    await build(
      {
        ...FIXTURE,
        "site/site.config.ts": config(`  tags: ["cells", "guides"],`),
        "site/pages/index.md": page("Home", `See [the manual](manual/#top).`),
        "site/pages/manual/index.md": page("Manual", `The manual.`),
        "docs/architecture.md": `# Architecture\n`,
        "docs/services/kv.md": `# KV\n`,
      },
      out,
    );
    expect(await readText(out, "/index.html")).toContain(`href="/manual/#top"`);
    // the folder is not copied as a file over the page's directory
    expect((await out.stats("/manual"))?.kind).toBe("directory");
  });
});

describe("relative links to repository folders", () => {
  it("go to the folder's README page, else to the repository", async () => {
    const out = new MemFilesApi();
    const { problems } = await build(
      {
        ...FIXTURE,
        "site/site.config.ts": config(
          `  tags: ["cells", "guides"],\n  repository: "https://github.com/o/r/blob/main",`,
        ),
        "docs/architecture.md": `# Architecture\n\n[KV](./services) and [examples](../examples/).\n`,
        "docs/services/kv.md": `# KV\n`,
        "docs/services/README.md": `# Services\n`,
        "examples/one/index.ts": `export {};\n`,
      },
      out,
    );
    expect(problems.filter((p) => p.message.includes("link"))).toEqual([]);
    const html = await readText(out, "/architecture/index.html");
    // docs/services/README.md is not a page here, so the folder goes to the repository
    expect(html).toContain(`href="https://github.com/o/r/blob/main/docs/services"`);
    expect(html).toContain(`href="https://github.com/o/r/blob/main/examples/"`);
  });
});
