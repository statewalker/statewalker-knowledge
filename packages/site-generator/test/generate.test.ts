// Seam 1: generate() over in-memory FilesApi projects; assertions on the files it writes.
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeAll, describe, expect, it } from "vitest";
import { type GenerateResult, generate } from "../src/index.ts";
import { FIXTURE, fixtureFiles } from "./fixture.ts";
import { readText as read } from "./read.ts";
import { seamEnv } from "./seam-env.ts";

describe("generate() over an in-memory project", () => {
  const out = new MemFilesApi();
  let result: GenerateResult;

  beforeAll(async () => {
    result = await generate({
      source: await fixtureFiles(),
      out,
      theme: seamEnv.theme,
      cache: seamEnv.cache,
      esbuild: seamEnv.esbuild,
    });
  }, 300_000);

  it("reports no problems", () => {
    expect(result.problems).toEqual([]);
  });

  it("writes the page HTML, rendered by the theme from the config and the page", async () => {
    const html = await read(out, "/index.html");
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<title>Tracer site</title>");
    expect(html).toContain('<link rel="canonical" href="https://tracer.example.com/"/>');
    expect(html).toContain("Hello from the tracer");
    expect(html).toMatch(/<div id="cell-\d+" class="cell" data-mode="js"><\/div>/);
  });

  it("writes the page's cell module and links it from the page", async () => {
    const html = await read(out, "/index.html");
    const src = html.match(/<script type="module" src="(\/_assets\/index-[0-9a-f]+\.js)"/)?.[1];
    expect(src).toBeDefined();
    const code = await read(out, src!);
    expect(code).toContain("The answer is");
    expect(code).not.toMatch(/from\s*["']https?:/);
  });

  it("writes the CSS with the theme's light and dark tokens and the classes used", async () => {
    const html = await read(out, "/index.html");
    const href = html.match(/<link rel="stylesheet" href="(\/_assets\/site-[0-9a-f]+\.css)"/)?.[1];
    expect(href).toBeDefined();
    const css = await read(out, href!);
    expect(css).toMatch(/:root\s*{[^}]*--background:/);
    expect(css).toMatch(/\.dark\s*{[^}]*--background:/);
    expect(css).toContain(".font-semibold");
    expect(css).not.toContain(".bg-red-500");
  });

  it("writes build.json listing the pages and their cells", async () => {
    const build = JSON.parse(await read(out, "/build.json"));
    expect(build.pages).toHaveLength(2);
    const home = build.pages.find((p: { slug: string }) => p.slug === "");
    expect(home).toMatchObject({
      slug: "",
      title: "Home",
      source: "site/pages/index.md",
    });
    expect(home.cells).toHaveLength(1);
    expect(home.cells[0].mode).toBe("js");
  });
});

describe("generate() with static checks", () => {
  it("runs them on the project and its config, and builds nothing when they report problems", async () => {
    const out = new MemFilesApi();
    const seen: string[] = [];
    const result = await generate({
      source: await fixtureFiles(),
      out,
      theme: seamEnv.theme,
      cache: seamEnv.cache,
      esbuild: seamEnv.esbuild,
      check: async ({ files, config }) => {
        seen.push(config.title, String(await files.exists("/site/pages/index.md")));
        return [{ page: "site/pages/index.md", message: "missing snippet" }];
      },
    });
    expect(seen).toEqual(["Tracer site", "true"]);
    expect(result.problems).toEqual([{ page: "site/pages/index.md", message: "missing snippet" }]);
    expect(await out.exists("/index.html")).toBe(false);
    expect(await out.exists("/build.json")).toBe(false);
  }, 300_000);
});

describe("generate() with pages whose slugs differ only by '/' and '-'", () => {
  const cellPage = (title: string, text: string) =>
    [`---`, `title: ${title}`, `---`, ``, "```js", `html\`<p>${text}</p>\``, "```", ``].join("\n");

  it("gives each page its own script with its own cell code", async () => {
    const out = new MemFilesApi();
    const result = await generate({
      source: await fixtureFiles({
        ...FIXTURE,
        "site/pages/a/b.md": cellPage("Slash", "Nested page cell"),
        "site/pages/a-b.md": cellPage("Dash", "Dashed page cell"),
      }),
      out,
      theme: seamEnv.theme,
      cache: seamEnv.cache,
      esbuild: seamEnv.esbuild,
    });
    expect(result.problems).toEqual([]);
    const scriptOf = async (path: string) => {
      const html = await read(out, path);
      const src = html.match(/<script type="module" src="(\/_assets\/[^"]+\.js)"/)?.[1];
      expect(src).toBeDefined();
      return { src: src!, code: await read(out, src!) };
    };
    const nested = await scriptOf("/a/b/index.html");
    const dashed = await scriptOf("/a-b/index.html");
    expect(nested.src).not.toBe(dashed.src);
    expect(nested.code).toContain("Nested page cell");
    expect(nested.code).not.toContain("Dashed page cell");
    expect(dashed.code).toContain("Dashed page cell");
    expect(dashed.code).not.toContain("Nested page cell");
  }, 300_000);
});

describe("generate() with a theme whose Layout imports a missing file", () => {
  it("reports the render entry's unresolvable import as a problem naming the theme file", async () => {
    // The theme as installed, but its Layout imports a file that does not exist.
    const theme = new Proxy(seamEnv.theme, {
      get(target, key, receiver) {
        if (key !== "read") return Reflect.get(target, key, receiver);
        return (path: string, options?: unknown) => {
          if (path.replace(/^\/*/, "/") !== "/src/Layout.tsx")
            return target.read(path, options as never);
          return (async function* () {
            let text = "";
            const dec = new TextDecoder();
            for await (const chunk of target.read(path))
              text += dec.decode(chunk, { stream: true });
            yield new TextEncoder().encode(`import "./absent-layout-part.ts";\n${text}`);
          })();
        };
      },
    });
    const out = new MemFilesApi();
    const result = await generate({
      source: await fixtureFiles(),
      out,
      theme,
      cache: seamEnv.cache,
      esbuild: seamEnv.esbuild,
    });
    expect(result.problems).toEqual([
      {
        page: "build",
        message: 'cannot resolve import "./absent-layout-part.ts" (in ~/theme/src/Layout.tsx)',
      },
    ]);
    expect(await out.exists("/index.html")).toBe(false);
  }, 300_000);
});
