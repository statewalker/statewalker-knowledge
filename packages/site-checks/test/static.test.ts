// The static checks over a project's files (FilesApi in, problems out): the prototype fixture
// passes, and each broken variant fails with a problem naming the page and the cause.
import { describe, expect, it } from "vitest";
import { checkSource, type SiteConfigLike } from "../src/index.ts";
import { loadSiteConfig } from "../src/node/index.ts";
import { FIXTURE_DIR, fixture, loadConfigText, memFiles } from "./fixture.ts";

const config = (await loadSiteConfig(FIXTURE_DIR)) as SiteConfigLike;

async function problemsOf(edit: (files: Record<string, string>) => void, cfg = config) {
  const files = fixture();
  edit(files);
  return checkSource({ files: await memFiles(files), config: cfg });
}

describe("checkSource()", () => {
  it("finds no problem in the fixture project", async () => {
    expect(await problemsOf(() => {})).toEqual([]);
  });

  it("does not run a fence marked run=false: code shown, never a cell", async () => {
    const page = "site/pages/guide/shown.md";
    const problems = await problemsOf((files) => {
      files[page] = [
        "---",
        "title: Shown",
        "description: Code shown, not run.",
        "---",
        "",
        "```ts run=false",
        'import { a } from "x";',
        'import { a } from "y";',
        "```",
        "",
        "~~~js run=false",
        "this is not javascript",
        "~~~",
        "",
      ].join("\n");
    });
    expect(problems).toEqual([]);
  });

  const GS = "site/pages/guide/getting-started.md";
  const LC = "site/pages/guide/live-cells.md";
  const edit = (path: string, from: string | RegExp, to: string) => (f: Record<string, string>) => {
    const before = f[path]!;
    f[path] = before.replace(from, to);
    if (f[path] === before) throw new Error(`fixture edit did not apply to ${path}`);
  };

  it.each([
    [
      "a snippet's file is missing",
      edit(GS, "packages/greeter/src/index.ts#greet", "packages/greeter/src/gone.ts#greet"),
      { page: GS, message: "snippet file not found: packages/greeter/src/gone.ts (line 17)" },
    ],
    [
      "a snippet's region is missing",
      edit(GS, "index.ts#greet", "index.ts#farewell"),
      {
        page: GS,
        message: "snippet region not found: packages/greeter/src/index.ts#farewell (line 17)",
      },
    ],
    [
      "a cell has a syntax error",
      edit(GS, 'greet("site generator")', 'greet("site generator"'),
      { page: GS, message: expect.stringMatching(/^cell \d+ \(ts\): .*\S/) },
    ],
    [
      "a page uses an undeclared tag",
      edit(LC, "tags: [guide, cells, react]", "tags: [guide, cells, reactjs]"),
      { page: LC, message: "tag not declared in site.config.ts tags: reactjs" },
    ],
    [
      "a page has no description",
      edit(LC, /^description: .*\n/m, ""),
      { page: LC, message: "missing description" },
    ],
    [
      "a fence is never closed",
      edit(LC, /```\n$/, ""),
      { page: LC, message: "code fence opened on line 60 is never closed" },
    ],
    [
      "the front matter does not parse",
      edit(LC, "tags: [guide, cells, react]", "tags: [guide, cells"),
      { page: LC, message: expect.stringMatching(/^front matter does not parse: /) },
    ],
    [
      "a nav entry names no page",
      edit("site/site.config.ts", '{ page: "guide/data" }', '{ page: "guide/datum" }'),
      { page: "site/site.config.ts", message: "nav entry names no page: guide/datum" },
    ],
    [
      "a workspace package's entry is missing",
      edit("site/site.config.ts", "packages/greeter/src/index.ts", "packages/greeter/src/main.ts"),
      {
        page: "site/site.config.ts",
        message: "package @demo/greeter: packages/greeter/src/main.ts not found",
      },
    ],
    [
      "a repository file is missing",
      (f: Record<string, string>) => delete f["GLOSSARY.md"],
      { page: "site/site.config.ts", message: "repository file not found: GLOSSARY.md" },
    ],
    [
      "the config file is missing",
      (f: Record<string, string>) => delete f["site/site.config.ts"],
      { page: "site/site.config.ts", message: "missing: a site needs site/site.config.ts" },
    ],
  ])("reports it when %s", async (_what, change, problem) => {
    const files = fixture();
    change(files);
    const cfg =
      files["site/site.config.ts"] === fixture()["site/site.config.ts"] ||
      !files["site/site.config.ts"]
        ? config
        : ((await loadConfigText(files["site/site.config.ts"]!)) as SiteConfigLike);
    expect(await checkSource({ files: await memFiles(files), config: cfg })).toEqual([problem]);
  });

  it("reports a config without a title or description", async () => {
    const { title: _t, description: _d, ...rest } = config;
    expect(await problemsOf(() => {}, rest)).toEqual([
      { page: "site/site.config.ts", message: "missing title" },
      { page: "site/site.config.ts", message: "missing description" },
    ]);
  });
});

describe("checkSource() rules", () => {
  it("runs a site's rules over its pages and config, after the built-in checks", async () => {
    const seen: string[] = [];
    const problems = await checkSource({
      files: await memFiles(fixture()),
      config,
      rules: [
        {
          name: "every page mentions greet",
          check: ({ pages, config: cfg }) => {
            seen.push(String(cfg.title));
            return pages
              .filter((p) => !p.text.includes("greet"))
              .map((p) => ({ page: p.path, message: `no greet (slug "${p.slug}")` }));
          },
        },
      ],
    });
    expect(seen).toEqual(["Demo project"]);
    expect(problems).toEqual([
      { page: "site/pages/guide/data.md", message: 'no greet (slug "guide/data")' },
      { page: "site/pages/index.md", message: 'no greet (slug "")' },
    ]);
  });

  it("gives rules each page's front matter and reads files through the site's FilesApi", async () => {
    const files = fixture();
    files["sources/root/GLOSSARY.md"] = "# Glossary\n";
    const out: string[] = [];
    await checkSource({
      files: await memFiles(files),
      config,
      rules: [
        {
          name: "probe",
          check: async ({ pages, read }) => {
            out.push(String(pages.find((p) => p.slug === "guide/live-cells")?.data.title));
            out.push(String(await read("sources/root/GLOSSARY.md")));
            out.push(String(await read("sources/gone.md")));
            return [];
          },
        },
      ],
    });
    expect(out).toEqual(["Live cells", "# Glossary\n", "undefined"]);
  });
});
