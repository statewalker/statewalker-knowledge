// Seam 1: generate() with the statewalker preset. A site naming the preset gets its default tokens
// (after the theme, before the site's own override) and links to the root glossary on the hub;
// a site not naming it gets neither.
import { statewalkerPreset } from "@statewalker/site-preset";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeAll, describe, expect, it } from "vitest";
import { type GenerateResult, generate } from "../src/index.ts";
import { FIXTURE, fixtureFiles } from "./fixture.ts";
import { readText as read } from "./read.ts";
import { seamEnv } from "./seam-env.ts";

// A small root glossary, mounted as the site's `root` source (`sources/root/`).
const ROOT_GLOSSARY = [
  "# Glossary",
  "",
  "**Project**: one repository under `github.com/statewalker`.",
  "",
  "**Project site**: a project's public documentation website.",
  "**Hub site**: statewalker.com, the site that links every project site.",
  "",
  "**Site kit**: the shared packages every project site is built with.",
  "",
].join("\n");

const TERMS_PAGE = [
  "---",
  "title: Terms",
  "description: Root terms in prose.",
  "tags: [guides]",
  "---",
  "",
  "# Project site basics",
  "",
  "Every PROJECT SITE is built with the site kit, and each project site has a theme.",
  "",
  "The [hub site](https://example.com/hub) links them all; the hub site lists them.",
  "",
  "Write `site kit` in code, and the kits are no term.",
  "",
  "```sh",
  "echo a Project in a block",
  "```",
  "",
].join("\n");

const OVERRIDE_PRIMARY = "oklch(0.61 0.21 31)";
const THEME_PRIMARY = "oklch(0.45 0.2 264)"; // site-theme's light --primary
const PRESET_PRIMARY = "oklch(0.5 0.17 240)"; // site-preset's light --primary

function config(preset: boolean) {
  return [
    `import { defineSite } from "@statewalker/site-generator";`,
    `export default defineSite({`,
    `  title: "Preset site",`,
    `  url: "https://tracer.example.com",`,
    `  tags: ["cells", "guides"],`,
    preset ? `  preset: "@statewalker/site-preset",` : "",
    `  themeOverride: "theme.css",`,
    `  repoFiles: { "sources/root/GLOSSARY.md": "glossary" },`,
    `});`,
    ``,
  ].join("\n");
}

async function build(preset: boolean) {
  const out = new MemFilesApi();
  const result = await generate({
    source: await fixtureFiles({
      ...FIXTURE,
      "site/site.config.ts": config(preset),
      "site/theme.css": `:root { --primary: ${OVERRIDE_PRIMARY}; }\n`,
      "site/pages/terms.md": TERMS_PAGE,
      "sources/root/GLOSSARY.md": ROOT_GLOSSARY,
    }),
    out,
    theme: seamEnv.theme,
    cache: seamEnv.cache,
    esbuild: seamEnv.esbuild,
    presets: { [statewalkerPreset.name]: statewalkerPreset },
  });
  const css = async (page: string) => {
    const html = await read(out, page);
    const href = html.match(/<link rel="stylesheet" href="(\/_assets\/site-[0-9a-f]+\.css)"/)?.[1];
    return read(out, href!);
  };
  return { out, result, css };
}

const GLOSSARY = "https://statewalker.com/glossary/";
const hrefs = (html: string, anchor: string) =>
  html.split(`href="${GLOSSARY}#${anchor}"`).length - 1;

describe("generate() for a site naming the statewalker preset", () => {
  let built: Awaited<ReturnType<typeof build>>;
  let result: GenerateResult;
  let terms: string;

  beforeAll(async () => {
    built = await build(true);
    result = built.result;
    terms = await read(built.out, "/terms/index.html");
  }, 300_000);

  it("reports no problems", () => {
    expect(result.problems).toEqual([]);
  });

  it("links the first mention of each root term to its anchor on the hub's glossary", () => {
    expect(terms).toContain(
      `Every <a class="root-term" href="${GLOSSARY}#term-project-site">PROJECT SITE</a> is built`,
    );
    expect(terms).toContain(
      `with the <a class="root-term" href="${GLOSSARY}#term-site-kit">site kit</a>, and`,
    );
    expect(hrefs(terms, "term-project-site")).toBe(1);
    expect(hrefs(terms, "term-site-kit")).toBe(1);
    // The longer term wins: "project site" is not a mention of "project".
    expect(hrefs(terms, "term-project")).toBe(0);
  });

  it("leaves headings, code, existing links and other words alone", () => {
    expect(terms).toContain(">Project site basics</h1>");
    expect(terms).toContain('<a href="https://example.com/hub">hub site</a> links them all');
    expect(terms).toContain(
      `the <a class="root-term" href="${GLOSSARY}#term-hub-site">hub site</a> lists them`,
    );
    expect(terms).toContain("<code>site kit</code>");
    expect(terms).toContain("the kits are no term");
    expect(terms).toMatch(/<pre><code[^>]*>echo a Project in a block\n<\/code><\/pre>/);
  });

  it("gives the root glossary's own page an anchor per term, and no links to itself", async () => {
    const glossary = await read(built.out, "/glossary/index.html");
    expect(glossary).toContain('<strong id="term-project-site">Project site</strong>:');
    expect(glossary).toContain('<strong id="term-site-kit">Site kit</strong>:');
    expect(glossary).not.toContain(GLOSSARY);
  });

  it("loads the preset's tokens after the theme's and before the site's override", async () => {
    const css = await built.css("/terms/index.html");
    const theme = css.indexOf(THEME_PRIMARY);
    const preset = css.indexOf(PRESET_PRIMARY);
    const override = css.indexOf(OVERRIDE_PRIMARY);
    expect(theme).toBeGreaterThanOrEqual(0);
    expect(preset).toBeGreaterThan(theme);
    expect(override).toBeGreaterThan(preset);
  });
});

describe("generate() for a site not naming a preset", () => {
  let built: Awaited<ReturnType<typeof build>>;

  beforeAll(async () => {
    built = await build(false);
  }, 300_000);

  it("gets neither the preset's tokens nor root-term links", async () => {
    expect(built.result.problems).toEqual([]);
    expect(await read(built.out, "/terms/index.html")).not.toContain(GLOSSARY);
    expect(await read(built.out, "/glossary/index.html")).not.toContain('id="term-');
    const css = await built.css("/terms/index.html");
    expect(css).not.toContain(PRESET_PRIMARY);
    expect(css).toContain(OVERRIDE_PRIMARY);
  });
});

describe("generate() for a site naming an unknown preset", () => {
  it("reports it and builds nothing", async () => {
    const out = new MemFilesApi();
    const result = await generate({
      source: await fixtureFiles({
        ...FIXTURE,
        "site/site.config.ts": config(true).replace("@statewalker/site-preset", "@acme/preset"),
        "site/theme.css": "",
        "site/pages/terms.md": TERMS_PAGE,
        "sources/root/GLOSSARY.md": ROOT_GLOSSARY,
      }),
      out,
      theme: seamEnv.theme,
      cache: seamEnv.cache,
      esbuild: seamEnv.esbuild,
      presets: { [statewalkerPreset.name]: statewalkerPreset },
    });
    expect(result.problems).toEqual([
      { page: "site.config.ts", message: "preset not found: @acme/preset" },
    ]);
    expect(await out.exists("/index.html")).toBe(false);
  });
});
