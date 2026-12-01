// Seam 2: the built site in a browser. The kit builds the fixture, a static server applies its
// `_headers`, and the runtime checks open every page in Chromium.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { checkBuiltSite, type RuntimeReport } from "../src/runtime/index.ts";
import { fixture } from "../test/fixture.ts";
import { buildProject } from "./build.ts";

let dist: string;
let report: RuntimeReport;

beforeAll(async () => {
  dist = await buildProject(fixture());
  report = await checkBuiltSite({ dir: dist });
}, 600_000);

describe("the runtime checks on the kit's build of the fixture", () => {
  it("pass", () => {
    expect(report.problems).toEqual([]);
  });

  it("check every page in light mode, dark mode and at phone width", () => {
    const pages = [
      "/",
      "/guide/getting-started/",
      "/guide/live-cells/",
      "/guide/data/",
      "/readme/",
      "/glossary/",
      "/changelog/",
    ];
    for (const page of pages) {
      const names = report.checks.filter((c) => c.page === page).map((c) => c.check);
      expect(names).toEqual(
        expect.arrayContaining([
          "loads",
          "no failed cells",
          "no page or console errors",
          "nothing fetched off-origin",
          "one root per live cell",
          "title",
          "canonical link names the page",
          "charts render",
          "tables render rows",
          "the CSP holds",
          "runs in dark mode",
          "dark mode changes the page colours",
          "no horizontal scroll at 390 px",
        ]),
      );
    }
  });

  it("drive every input that feeds another cell: the slider, the name and the region", () => {
    const inputs = report.checks.filter((c) => /^input in cell \d+ drives/.test(c.check));
    expect(inputs.map((c) => [c.page, c.ok])).toEqual([
      ["/guide/data/", true],
      ["/guide/live-cells/", true],
      ["/guide/live-cells/", true],
    ]);
  });

  it("click the React component with a button (the site's Counter)", () => {
    const react = report.checks.filter((c) => c.check.startsWith("React state updates"));
    expect(react.map((c) => [c.page, c.ok])).toEqual([["/guide/live-cells/", true]]);
  });

  it("check the site's sitemap, robots.txt and _redirects", () => {
    const files = ["/sitemap.xml", "/robots.txt", "/_redirects"];
    expect(
      report.checks.filter((c) => files.includes(c.page)).map((c) => [c.page, c.check, c.ok]),
    ).toEqual([
      ["/sitemap.xml", "lists every page", true],
      ["/robots.txt", "points at the sitemap", true],
      ["/_redirects", "every line names a source and a target", true],
    ]);
  });
});

/** A copy of the built site with one file changed. */
function variant(file: string, change: (text: string) => string): string {
  const dir = mkdtempSync(join(tmpdir(), "site-checks-variant-"));
  cpSync(dist, dir, { recursive: true });
  writeFileSync(join(dir, "_assets/broken.js"), 'throw new Error("broken on purpose");\n');
  const path = join(dir, file);
  const before = (() => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return "";
    }
  })();
  const after = change(before);
  if (after === before) throw new Error(`variant did not change ${file}`);
  writeFileSync(path, after);
  return dir;
}

const PAGE = "guide/live-cells/index.html";

describe("a broken built site fails with a problem naming the page and the cause", () => {
  it.each([
    [
      "a script throws",
      PAGE,
      (t: string) =>
        t.replace("</body>", `<script type="module" src="/_assets/broken.js"></script></body>`),
      {
        page: "/guide/live-cells/",
        message: expect.stringMatching(/^no page or console errors: .*broken on purpose/),
      },
    ],
    [
      "a page fetches off-origin",
      PAGE,
      (t: string) =>
        t.replace("</body>", `<img src="https://cdn.example.com/x.png" alt=""></body>`),
      {
        page: "/guide/live-cells/",
        message: "nothing fetched off-origin: https://cdn.example.com/x.png",
      },
    ],
    [
      "a page names a resource with a malformed escape",
      PAGE,
      (t: string) => t.replace("</body>", `<img src="/a%E0.png" alt=""></body>`),
      {
        page: "/guide/live-cells/",
        message: expect.stringMatching(/^no page or console errors: .*status of 400/),
      },
    ],
    [
      "a cell failed",
      PAGE,
      (t: string) =>
        t.replace(
          "</main>",
          `<div class="observablehq--error">RuntimeError: x is not defined</div></main>`,
        ),
      { page: "/guide/live-cells/", message: "no failed cells: RuntimeError: x is not defined" },
    ],
    [
      "a live cell lost its root",
      PAGE,
      (t: string) => t.replace(/<div id="cell-(\d+)" class="cell" data-mode="js"><\/div>/, ""),
      {
        page: "/guide/live-cells/",
        message: "one root per live cell: 9 live cells in build.json, 8 roots on the page",
      },
    ],
    [
      "the page overflows a phone",
      PAGE,
      (t: string) => t.replace("</main>", `<div style="width:1000px;height:1px"></div></main>`),
      {
        page: "/guide/live-cells/",
        message: expect.stringMatching(/^no horizontal scroll at 390 px: overflows by \d+ px$/),
      },
    ],
    [
      "the CSP blocks the theme's inline script",
      "_headers",
      () => "/*\n  Content-Security-Policy: default-src 'self'\n",
      {
        page: "/guide/live-cells/",
        message: expect.stringMatching(/^the CSP holds: script-src(-elem)? blocked inline/),
      },
    ],
  ])("when %s", async (_what, file, change, problem) => {
    const { problems } = await checkBuiltSite({
      dir: variant(file, change),
      pages: ["guide/live-cells"],
    });
    expect(problems).toContainEqual(problem);
  });
});
