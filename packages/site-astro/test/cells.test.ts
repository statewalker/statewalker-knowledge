// biome-ignore-all lint/suspicious/noTemplateCurlyInString: these strings are Markdown prose holding `${…}` expressions
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isCellFence, PageCells } from "../src/cells/compile.ts";
import { sourceFence } from "../src/cells/satteri.ts";
import { splitExpressions } from "../src/cells/scan.ts";
import { esmShPackage, htlWithoutInlineHandlers } from "../src/cells/vite.ts";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The source line (0-based) each generated line of a source map's `mappings` maps to. */
function decodeLines(mappings: string): number[] {
  let line = 0;
  return mappings.split(";").map((segment) => {
    const values: number[] = [];
    let value = 0;
    let shift = 0;
    for (const ch of segment.split(",")[0] ?? "") {
      const digit = B64.indexOf(ch);
      value += (digit & 31) << shift;
      if (digit & 32) shift += 5;
      else {
        values.push(value & 1 ? -(value >> 1) : value >> 1);
        value = 0;
        shift = 0;
      }
    }
    line += values[2] ?? 0;
    return line;
  });
}

describe("cell fences", () => {
  it("are fences of js, ts or tsx whose info string has `cell`", () => {
    expect(isCellFence({ lang: "js", meta: "cell" })).toBe(true);
    expect(isCellFence({ lang: "tsx", meta: "cell echo" })).toBe(true);
    expect(isCellFence({ lang: "js", meta: null })).toBe(false);
    expect(isCellFence({ lang: "js", meta: "title=x" })).toBe(false);
    expect(isCellFence({ lang: "python", meta: "cell" })).toBe(false);
  });

  it("plan an echoed block without the cell words, and hidden outputs", () => {
    const page = new PageCells("/s/content/a.md");
    expect(page.add({ lang: "js", meta: "cell echo title=x", value: "1 + 1", line: 3 })).toEqual({
      echo: true,
      staticMeta: "title=x",
      html: '<div class="sw-cell" data-cell="1"></div>',
    });
    expect(page.add({ lang: "js", meta: "cell hidden", value: "2", line: 9 })?.html).toContain(
      " hidden",
    );
    expect(page.add({ lang: "js", meta: "", value: "3", line: 12 })).toBeUndefined();
  });

  it("plan a `run` cell: held until its Run button, the word left out of the echoed block", () => {
    const page = new PageCells("/s/content/a.md");
    expect(
      page.add({ lang: "js", meta: "cell echo run title=x", value: "1 + 1", line: 3 }),
    ).toEqual({
      echo: true,
      staticMeta: "title=x",
      html: '<div class="sw-cell" data-cell="1" data-run></div>',
    });
    page.add({ lang: "js", meta: "cell", value: "2", line: 7 });
    const { code } = page.module("/client.ts", "a");
    expect(code).toMatch(/id: 1,.* run: true,/);
    expect(code).not.toMatch(/id: 2,.* run: true/);
  });

  it("keep a shown cell's code in its placeholder when asked, for readers that run no cells (RSS)", () => {
    expect(
      new PageCells("/s/content/a.md").add({ lang: "js", meta: "cell", value: "1", line: 3 })?.html,
    ).toBe('<div class="sw-cell" data-cell="1"></div>');
    const page = new PageCells("/s/content/a.md", { sources: true });
    expect(page.add({ lang: "js", meta: "cell", value: "a < b && c", line: 3 })?.html).toBe(
      '<div class="sw-cell" data-cell="1"><pre class="sw-cell-source"><code>a &lt; b &amp;&amp; c</code></pre></div>',
    );
    // An echoed cell shows its code already; a hidden one shows nothing.
    expect(page.add({ lang: "js", meta: "cell echo", value: "1", line: 7 })?.html).not.toContain(
      "sw-cell-source",
    );
    expect(page.add({ lang: "js", meta: "cell hidden", value: "2", line: 9 })?.html).not.toContain(
      "sw-cell-source",
    );
  });
});

describe("a page's module", () => {
  const source = (code: string) => code.split("\n");

  it("keeps each cell's source on its Markdown line", () => {
    const page = new PageCells("/s/content/a.md");
    // Fence opens on line 5: its source is on lines 6 and 7.
    page.add({ lang: "js", meta: "cell", value: "const a = 1;\nthrow new Error('x');", line: 5 });
    // An inline expression on line 12, an expression cell on line 20.
    page.addInline("a + 1", 12);
    page.add({ lang: "js", meta: "cell", value: "a * 2", line: 19 });
    const lines = source(page.module("/kit/client.ts", "content/a.md").code);
    expect(lines[5]).toContain("const a = 1;");
    expect(lines[6]).toContain("throw new Error('x');");
    expect(lines[11]).toContain("a + 1");
    expect(lines[19]).toContain("a * 2");
  });

  it("keeps cells on their lines when they sit close together", () => {
    const page = new PageCells("/s/content/a.md");
    // Fences back to back: lines 1-3 and 4-6, the second throwing on line 5.
    page.add({ lang: "js", meta: "cell", value: "const a = 1;", line: 1 });
    page.add({ lang: "js", meta: "cell", value: "throw new Error(a);", line: 4 });
    // Two inline expressions on line 8, one on line 9.
    page.addInline("a", 8);
    page.addInline("a + 1", 8);
    page.addInline("a * 2", 9);
    const { code, map } = page.module("/kit/client.ts", "content/a.md");
    const lines = source(code);
    expect(lines[1]).toContain("const a = 1;");
    expect(lines[4]).toContain("throw new Error(a);");
    expect(lines[7]).toMatch(/\ba\b.*\ba \+ 1\b/);
    expect(lines[8]).toContain("a * 2");
    // Every generated line maps to the Markdown line it stands on.
    expect(decodeLines(map.mappings).slice(0, 9)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("maps a cell that cannot reach its line to its Markdown line", () => {
    const page = new PageCells("/s/content/a.md");
    // The comment sends the first cell's end to line 4, so the second cannot join line 3.
    page.addInline("x // y", 3);
    page.addInline("zz", 3);
    const { code, map } = page.module("/kit/client.ts", "content/a.md");
    const at = source(code).findIndex((l) => l.includes("zz"));
    expect(at).toBeGreaterThan(2);
    expect(decodeLines(map.mappings)[at]).toBe(2);
  });

  it("maps every line to the same line of the Markdown file", () => {
    const page = new PageCells("/s/content/a.md");
    page.add({ lang: "js", meta: "cell", value: "1", line: 4 });
    const { code, map } = page.module("/kit/client.ts", "content/a.md", "# md");
    expect(map.sources).toEqual(["/s/content/a.md"]);
    expect(map.sourcesContent).toEqual(["# md"]);
    expect(map.mappings.split(";")).toHaveLength(code.split("\n").length);
    expect(map.mappings.split(";").slice(0, 3)).toEqual(["AAAA", "AACA", "AACA"]);
  });

  it("resolves npm: imports to packages and relative imports from the Markdown folder", () => {
    const page = new PageCells("/s/content/guides/a.md");
    page.add({
      lang: "js",
      meta: "cell",
      value: 'import * as d3 from "npm:d3";\nimport { x } from "../lib/x.ts";',
      line: 1,
    });
    const { code } = page.module("/kit/client.ts", "content/guides/a.md");
    expect(code).toContain('import("d3")');
    expect(code).toContain('import("/s/content/lib/x.ts")');
  });

  it("keeps a cell the transpiler refuses, with its message", () => {
    const page = new PageCells("/s/content/a.md");
    page.add({ lang: "js", meta: "cell", value: "const = ;", line: 3 });
    expect(page.module("/kit/client.ts", "content/a.md").code).toMatch(/line: 4, error: "/);
  });
});

describe("${…} in prose", () => {
  it("allows } inside the expression: objects, strings, templates, comments", () => {
    const parts = splitExpressions('a ${ {x: "}"}.x } b ${`t${1}}`} c ${f(/* } */ 1)} d');
    expect(parts?.filter((p) => "expr" in p).map((p) => ("expr" in p ? p.expr : ""))).toEqual([
      '{x: "}"}.x',
      "`t${1}}`",
      "f(/* } */ 1)",
    ]);
    expect(parts?.filter((p) => "text" in p).map((p) => ("text" in p ? p.text : ""))).toEqual([
      "a ",
      " b ",
      " c ",
      " d",
    ]);
  });

  it("leaves text without a closed expression alone", () => {
    expect(splitExpressions("no expression")).toBeUndefined();
    expect(splitExpressions("an open ${ never closed")).toBeUndefined();
    expect(splitExpressions("an empty ${ } one")).toBeUndefined();
  });
});

describe("esm.sh imports", () => {
  it("name the installed package and path", () => {
    expect(esmShPackage("https://esm.sh/d3@7.9.0")).toBe("d3");
    expect(esmShPackage("https://esm.sh/@observablehq/plot@0.6/dist/x.js?bundle")).toBe(
      "@observablehq/plot/dist/x.js",
    );
  });
});

// statewalker-root#572: ```ts src="<path>"``` shows a repository file.
describe("a fence with src", () => {
  const repo = () => {
    const root = mkdtempSync(join(tmpdir(), "src-fence-"));
    mkdirSync(join(root, "repo", "lib"), { recursive: true });
    writeFileSync(join(root, "repo", "lib", "a.ts"), "export const a = 1;\n");
    writeFileSync(join(root, "repo", "lib", "..x.ts"), "export const x = 2;\n");
    writeFileSync(join(root, "secret.txt"), "outside\n");
    symlinkSync(join(root, "secret.txt"), join(root, "repo", "lib", "link.txt"));
    return { root, repo: realpathSync(join(root, "repo")) };
  };

  it("shows the file, titled with its path, and keeps the rest of the meta", () => {
    const { root, repo: r } = repo();
    try {
      expect(sourceFence('src="lib/a.ts" ins={1}', r, "p.md")).toEqual({
        meta: 'ins={1} title="lib/a.ts"',
        value: "export const a = 1;",
      });
      expect(sourceFence('src="lib/..x.ts"', r, "p.md")?.value).toBe("export const x = 2;");
      expect(sourceFence("title=x", r, "p.md")).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a path, or a link, that leads out of the repository", () => {
    const { root, repo: r } = repo();
    try {
      expect(() => sourceFence('src="../secret.txt"', r, "p.md")).toThrow(/p\.md.*outside/);
      expect(() => sourceFence('src="lib/link.txt"', r, "p.md")).toThrow(/p\.md.*through a link/);
      expect(() => sourceFence('src="lib/none.ts"', r, "p.md")).toThrow(/p\.md.*no such file/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("htl under the site's policy", () => {
  const source = readFileSync(createRequire(import.meta.url).resolve("htl"), "utf8");

  it("writes function-valued attributes under a name that is no inline handler", () => {
    const out = htlWithoutInlineHandlers(source);
    expect(out).toBeDefined();
    expect(out).toContain('"data-htl-" + name + "="');
    expect(out).toContain('node[name.startsWith("data-htl-") ? name.slice(9) : name] = value;');
  });

  it("leaves a source it does not know alone", () => {
    expect(htlWithoutInlineHandlers("export const html = () => {};")).toBeUndefined();
  });
});
