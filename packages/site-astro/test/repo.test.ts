import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkLinks } from "../src/check/links.ts";
import { buildSite } from "../src/index.ts";
import { fixtures, mainText } from "./support.ts";

// The site's generators import the kit by its name (`@statewalker/site-astro/api`), as a real
// site does: the copy sits inside the package, so Node resolves the name to the kit itself.
const sites = new URL("../.test-sites/", import.meta.url).pathname;

function copyRepo(): { repo: string; site: string; done: () => void } {
  mkdirSync(sites, { recursive: true });
  const root = mkdtempSync(sites);
  const repo = join(root, "repo");
  cpSync(join(fixtures, "repo"), repo, { recursive: true });
  return {
    repo,
    site: join(repo, "site"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

const page = (out: string, path: string) =>
  readFileSync(join(out, path.replace(/^\//, ""), "index.html"), "utf8");
/** The links of a page's Markdown (not its edit link, pagination or heading anchors). */
const hrefs = (html: string) =>
  [
    ...(/<div class="sl-markdown-content">[\s\S]*?<footer/.exec(html)?.[0] ?? "").matchAll(
      /<a\s[^>]*?href="([^"]*)"/g,
    ),
  ]
    .map((m) => m[1] as string)
    .filter((href) => !href.startsWith("#"));

describe("a site rendering its repository's files, with generators", () => {
  let fx: ReturnType<typeof copyRepo>;
  let out: string;
  beforeAll(async () => {
    fx = copyRepo();
    out = (await buildSite({ siteDir: fx.site, logLevel: "error" })).outDir;
  }, 240_000);
  afterAll(() => fx?.done());

  it("renders the README in place as the home page, asides and all", () => {
    const home = page(out, "/");
    expect(home).toContain("<title>Shapes Project");
    expect(mainText(home)).toContain("Rendered from the repository");
    expect(home).toContain("starlight-aside--note");
  });

  it("serves a folder of repository docs under its prefix, with heading anchors", () => {
    const guide = page(out, "/docs/guide/");
    expect(guide).toContain("<title>Guide");
    expect(guide).toMatch(/<h2 id="install"/);
    expect(existsSync(join(out, "docs/other/index.html"))).toBe(true);
  });

  it("points relative links at the pages the files became, else at the file on GitHub", () => {
    expect(hrefs(page(out, "/"))).toEqual([
      "/docs/guide/#install",
      "/docs/other/",
      "https://github.com/statewalker/shapes/blob/main/packages/shapes/README.md",
      "https://github.com/statewalker/shapes/blob/main/packages/shapes/src/index.ts",
    ]);
    expect(hrefs(page(out, "/docs/guide/"))).toEqual(["/", "/docs/other/", "/examples/one/"]);
    // The site's own pages link to repository files the same way.
    expect(hrefs(page(out, "/about/"))).toEqual(["/docs/guide/"]);
  });

  it("edits a repository page at its path in the repository", () => {
    expect(page(out, "/docs/guide/")).toContain(
      'href="https://github.com/statewalker/shapes/edit/main/docs/guide.md"',
    );
    expect(page(out, "/about/")).toContain(
      'href="https://github.com/statewalker/shapes/edit/main/site/content/about.md"',
    );
    // A generated page has no file to edit.
    expect(page(out, "/examples/one/")).not.toContain("/edit/main/");
  });

  it("builds a generator's pages, data, served files and sidebar entries", () => {
    const one = page(out, "/examples/one/");
    expect(one).toContain("<title>Example one");
    // The sidebar group the generator returned, with its badge.
    expect(one).toMatch(/Examples[\s\S]*href="\/examples\/one\/"[\s\S]*differs/);
    expect(readFileSync(join(out, "examples.txt"), "utf8")).toBe("served as is\n");
    // The page's cell imports the generator's data: it is bundled into the site.
    expect(one).toContain("<sw-cells");
    const bundled = (readdirSync(out, { recursive: true }) as string[])
      .filter((f) => f.endsWith(".js"))
      .map((f) => readFileSync(join(out, f), "utf8"))
      .join("\n");
    expect(bundled).toMatch(/Example one[`"']?,\s*"?answer"?:\s*41/);
  });

  it("generates API reference pages from a package's TypeScript exports", () => {
    const pkg = page(out, "/api/shapes/");
    expect(mainText(pkg)).toContain("Geometry for the fixture.");
    expect(hrefs(pkg)).toEqual(
      expect.arrayContaining(["/api/shapes/area/", "/api/shapes/circle/"]),
    );
    const area = page(out, "/api/shapes/area/");
    expect(mainText(area)).toContain("The area of a shape.");
    expect(page(out, "/")).toMatch(/href="\/api\/shapes\/"/);
  });

  it("points the README's relative links on its API page where the README's own would go", () => {
    expect(hrefs(page(out, "/api/shapes/"))).toEqual(
      expect.arrayContaining([
        "/docs/guide/#install",
        "https://github.com/statewalker/shapes/blob/main/packages/shapes/src/shapes.ts",
      ]),
    );
  });

  it("shows a repository file in a fence with `src`, titled with its path", () => {
    const about = page(out, "/about/");
    expect(about).toContain("packages/shapes/src/shapes.ts");
    expect(mainText(about)).toContain("Distance from the centre to the edge.");
    expect(about).not.toContain('src="packages/shapes');
  });

  it("resolves a cell's import through site.json `aliases`", () => {
    const assets = join(out, "_astro");
    const bundled = readdirSync(assets, { recursive: true })
      .map(String)
      .filter((f) => f.endsWith(".js"))
      .some((f) =>
        readFileSync(join(assets, f), "utf8").includes("shapes runtime, from the alias"),
      );
    expect(bundled).toBe(true);
  });

  it("leaves no broken link or anchor between the pages", () => {
    expect(checkLinks(out)).toEqual([]);
  });
});

describe("site.json for repository files and generators", () => {
  it("fails the build naming a `generated` nav key no generator returned", async () => {
    const fx = copyRepo();
    try {
      const file = join(fx.site, "site.json");
      const site = JSON.parse(readFileSync(file, "utf8"));
      site.nav.push({ generated: "conformance" });
      writeFileSync(file, JSON.stringify(site));
      await expect(buildSite({ siteDir: fx.site, logLevel: "error" })).rejects.toThrow(
        /nav\[4\]\.generated: no generator returned "conformance"/,
      );
    } finally {
      fx.done();
    }
  }, 120_000);

  /**
   * Builds the repository fixture with `about.md` replaced, expecting the build to fail. A build
   * that failed while rendering Markdown still saves Astro's content store 500 ms later: the copy
   * stays until then, or that save fails on a removed folder.
   */
  async function failsToBuild(markdown: string, error: RegExp) {
    const fx = copyRepo();
    try {
      writeFileSync(join(fx.site, "content", "about.md"), markdown);
      await expect(buildSite({ siteDir: fx.site, logLevel: "error" })).rejects.toThrow(error);
    } finally {
      await new Promise((r) => setTimeout(r, 1500));
      fx.done();
    }
  }

  it(
    "fails the build naming the page and the path of a `src` fence whose file is missing",
    () =>
      failsToBuild(
        '# About\n\n```ts src="packages/shapes/src/gone.ts"\n```\n',
        /about\.md.*packages\/shapes\/src\/gone\.ts/s,
      ),
    120_000,
  );

  it(
    "refuses `src` on a cell, which would otherwise turn it into static code",
    () =>
      failsToBuild(
        '# About\n\n```js cell src="packages/shapes/src/shapes.ts"\n1\n```\n',
        /about\.md.*a cell cannot take src/s,
      ),
    120_000,
  );

  it(
    "refuses a `src` fence naming a file outside the repository",
    () =>
      failsToBuild(
        '# About\n\n```ts src="../outside.ts"\n```\n',
        /about\.md.*outside the repository/s,
      ),
    120_000,
  );

  it("refuses two files that would be one page", async () => {
    const fx = copyRepo();
    try {
      const file = join(fx.site, "site.json");
      const site = JSON.parse(readFileSync(file, "utf8"));
      site.files["docs/other.md"] = "docs/guide";
      site.generators = [];
      site.nav = [];
      writeFileSync(file, JSON.stringify(site));
      await expect(buildSite({ siteDir: fx.site, logLevel: "error" })).rejects.toThrow(
        /page docs\/guide comes from both .*docs\/(guide|other)\.md and .*docs\/(guide|other)\.md/,
      );
    } finally {
      fx.done();
    }
  }, 120_000);
});
