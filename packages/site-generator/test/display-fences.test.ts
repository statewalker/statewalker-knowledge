// Seam 1: code fences shown and not run. In a `site/pages/` page a fence runs as a live cell
// unless its info says `run=false` (Observable Framework's notation); a repository file rendered
// as a page (`repoFiles`) is documentation, so none of its fences run.
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeAll, describe, expect, it } from "vitest";
import { type GenerateResult, generate } from "../src/index.ts";
import { fixtureFiles } from "./fixture.ts";
import { readText } from "./read.ts";
import { seamEnv } from "./seam-env.ts";

const fence = (info: string, body: string) => [`\`\`\`${info}`, body, "```"].join("\n");

describe("display-only fences", () => {
  const out = new MemFilesApi();
  let result: GenerateResult;

  beforeAll(async () => {
    result = await generate({
      source: await fixtureFiles({
        "site/site.config.ts": [
          `import { defineSite } from "@statewalker/site-generator";`,
          `export default defineSite({ title: "Fences", repoFiles: { "README.md": "readme" } });`,
        ].join("\n"),
        "site/pages/index.md": [
          `---`,
          `title: Home`,
          `description: Home.`,
          `---`,
          ``,
          fence(
            "ts run=false",
            `import { loadProject } from "@example/not-installed";\nconst a = 1 < 2;`,
          ),
          ``,
          fence("ts run=false", `import { loadProject } from "@example/other";`),
          ``,
          fence("js", `html\`<p data-testid="live">\${6 * 7}</p>\``),
          ``,
        ].join("\n"),
        "README.md": [
          `# Readme`,
          ``,
          fence("ts", `import { x } from "@example/not-installed";\nconst x = 1;`),
          ``,
          fence("html", `<script>alert(1)</script>`),
          ``,
          "````md",
          fence("js", "nested"),
          "````",
          ``,
        ].join("\n"),
      }),
      out,
      theme: seamEnv.theme,
      cache: seamEnv.cache,
      esbuild: seamEnv.esbuild,
    });
  }, 300_000);

  it("builds with no problems, running only the live fence", () => {
    expect(result.problems).toEqual([]);
    const cells = Object.fromEntries(result.pages.map((p) => [p.slug, p.cells.length]));
    expect(cells).toEqual({ "": 1, readme: 0 });
  });

  it("shows a run=false fence as highlighted code, escaped", async () => {
    const home = await readText(out, "/index.html");
    expect(home).toContain(
      `<pre><code class="language-ts">import { loadProject } from &quot;@example/not-installed&quot;;\nconst a = 1 &lt; 2;\n</code></pre>`,
    );
    expect(home).not.toContain("run=false");
  });

  it("shows every fence of a repository file as code", async () => {
    const readme = await readText(out, "/readme/index.html");
    expect(readme).toContain(`<code class="language-ts">import { x }`);
    expect(readme).toContain(`<code class="language-html">&lt;script&gt;alert(1)&lt;/script&gt;`);
    expect(readme).toContain("```js\nnested\n```");
  });
});
