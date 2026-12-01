// Seam 1: visitor statistics (statewalker-root#508). A normal build loads the Umami script with the
// site's website id and the theme's event script on every page; a preview build loads neither.
// Every footer links the privacy page, and statistics without one are a problem.
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeAll, describe, expect, it } from "vitest";
import { type GenerateResult, generate } from "../src/index.ts";
import { FIXTURE, fixtureFiles } from "./fixture.ts";
import { readText as read } from "./read.ts";
import { seamEnv } from "./seam-env.ts";

const PAGES = ["/index.html", "/guide/index.html", "/tags/index.html", "/tags/cells/index.html"];
const STATS_SCRIPT = /<script[^>]*src="https:\/\/stats\.example\.com\/script\.js"[^>]*><\/script>/g;

async function build(files = FIXTURE, extra: Partial<Parameters<typeof generate>[0]> = {}) {
  const out = new MemFilesApi();
  const result = await generate({
    source: await fixtureFiles(files),
    out,
    theme: seamEnv.theme,
    cache: seamEnv.cache,
    esbuild: seamEnv.esbuild,
    ...extra,
  });
  return { out, result };
}

/** The `src` of every module script the page loads, read from the output. */
async function moduleScripts(out: FilesApi, html: string): Promise<string[]> {
  const srcs = [...html.matchAll(/<script type="module" src="(\/_assets\/[^"]+\.js)"/g)];
  return Promise.all(srcs.map((m) => read(out, m[1] ?? "")));
}

describe("a normal build with statistics", () => {
  let out: FilesApi;
  let result: GenerateResult;
  beforeAll(async () => {
    ({ out, result } = await build());
  }, 300_000);

  it("reports no problems", () => {
    expect(result.problems).toEqual([]);
  });

  it("loads the statistics script once per page, with the site's website id and host", async () => {
    for (const path of PAGES) {
      const html = await read(out, path);
      const tags = html.match(STATS_SCRIPT) ?? [];
      expect(tags, path).toHaveLength(1);
      expect(tags[0]).toContain('data-website-id="w1"');
      expect(tags[0]).toContain('data-domains="tracer.example.com"');
      expect(tags[0]).toMatch(/\sdefer(="")?[\s>]/);
    }
  });

  it("loads the theme's event script on every page", async () => {
    for (const path of PAGES) {
      const code = (await moduleScripts(out, await read(out, path))).join("\n");
      expect(code, path).toContain("snippet-copy");
      expect(code, path).toContain("outbound-link");
    }
  });

  it("links the privacy page from every footer", async () => {
    for (const path of PAGES) {
      const footer = (await read(out, path)).match(/<footer[\s\S]*?<\/footer>/)?.[0] ?? "";
      expect(footer, path).toMatch(
        /<a href="https:\/\/hub\.example\.com\/privacy\/"[^>]*>Privacy</,
      );
    }
  });
});

describe("the demos index of a build with statistics", () => {
  let out: FilesApi;
  beforeAll(async () => {
    ({ out } = await build(FIXTURE, {
      demos: [{ name: "chat", title: "Chat", url: "https://chat.demo.example.com/" }],
    }));
  }, 300_000);

  it("marks each demo link for the theme's demo-launch event and loads the event script", async () => {
    const html = await read(out, "/demos/index.html");
    expect(html).toMatch(/<a href="https:\/\/chat\.demo\.example\.com\/"[^>]* data-demo="chat"/);
    expect(html.match(STATS_SCRIPT) ?? []).toHaveLength(1);
    const code = (await moduleScripts(out, html)).join("\n");
    expect(code).toContain("demo-launch");
  });
});

describe("a preview build", () => {
  let out: FilesApi;
  beforeAll(async () => {
    ({ out } = await build(FIXTURE, { preview: true }));
  }, 300_000);

  it("has no statistics script and no statistics host in its CSP", async () => {
    for (const path of PAGES) expect(await read(out, path)).not.toMatch(STATS_SCRIPT);
    expect(await read(out, "/_headers")).not.toContain("stats.example.com");
  });

  it("still links the privacy page", async () => {
    expect(await read(out, "/index.html")).toContain('href="https://hub.example.com/privacy/"');
  });
});

describe("the statistics and privacy page given by the host", () => {
  it("override the config's (the central build's registry)", async () => {
    const { out, result } = await build(FIXTURE, {
      analytics: { provider: "umami", src: "https://stats.example.org/s.js", websiteId: "w2" },
      privacy: "https://example.org/privacy/",
    });
    expect(result.problems).toEqual([]);
    const html = await read(out, "/index.html");
    expect(html).toMatch(
      /<script[^>]*src="https:\/\/stats\.example\.org\/s\.js"[^>]*data-website-id="w2"/,
    );
    expect(html).toContain('href="https://example.org/privacy/"');
  }, 300_000);
});

describe("statistics without a privacy page", () => {
  it("are a problem: visitors must be told what is measured", async () => {
    const files = {
      ...FIXTURE,
      "site/site.config.ts": String(FIXTURE["site/site.config.ts"]).replace(
        `  privacy: "https://hub.example.com/privacy/",\n`,
        "",
      ),
    };
    const { result } = await build(files);
    expect(result.problems).toEqual([
      { page: "site.config.ts", message: "analytics needs a privacy page: set privacy" },
    ]);
  }, 300_000);

  it("are no problem in a preview build, which has no statistics", async () => {
    const files = {
      ...FIXTURE,
      "site/site.config.ts": String(FIXTURE["site/site.config.ts"]).replace(
        `  privacy: "https://hub.example.com/privacy/",\n`,
        "",
      ),
    };
    const { result } = await build(files, { preview: true });
    expect(result.problems).toEqual([]);
  }, 300_000);
});
