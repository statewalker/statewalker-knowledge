// biome-ignore-all lint/suspicious/noTemplateCurlyInString: these strings are Markdown prose holding `${…}` expressions
// llms.txt and llms-full.txt (llmstxt.org): what an agent reads instead of the site's pages.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type LlmsPage, leadParagraph, llmsFullTxt, llmsTxt } from "../src/llms.ts";
import { parseSiteConfig } from "../src/site-config.ts";

let root: string | undefined;
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

/** A repository with a site folder of the given files (path from the repository → text). */
function repo(files: Record<string, string>): { repoRoot: string; contentDir: string } {
  root = mkdtempSync(join(tmpdir(), "site-astro-llms-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return { repoRoot: root, contentDir: join(root, "site", "content") };
}

const page = (id: string, title: string, more: Partial<LlmsPage> = {}): LlmsPage => ({
  id,
  title,
  body: "",
  ...more,
});

describe("llms.txt", () => {
  it("has the site's title and description, then one link per page, grouped by the navigation", () => {
    const { contentDir } = repo({
      "site/content/guides/start.md": "",
      "site/content/guides/more.md": "",
    });
    const site = parseSiteConfig({
      title: "Fixture",
      description: "A site the tests build",
      url: "https://fixture.example.com",
      nav: [
        { page: "" },
        {
          label: "Guides",
          items: [
            { page: "guides/start" },
            { link: "https://example.com/elsewhere", label: "Elsewhere" },
            { label: "Deeper", items: [{ page: "Guides/More", label: "More" }] },
          ],
        },
        // Every page is listed once: the first place the navigation names it.
        { label: "All guides", dir: "guides" },
      ],
    });
    const pages = [
      page("index", "Home", { description: "The home page." }),
      page("guides/more", "More [about] it"),
      page("guides/start", "Getting started", {
        description: "What a reader sees.",
        agentSummary: "What an agent\n  reads instead.",
      }),
    ];
    expect(llmsTxt({ site, pages, contentDir })).toBe(
      [
        "# Fixture",
        "",
        "> A site the tests build",
        "",
        "Every page's full text, in one file: [llms-full.txt](https://fixture.example.com/llms-full.txt)",
        "",
        "## Pages",
        "",
        "- [Home](https://fixture.example.com/): The home page.",
        "",
        "## Guides",
        "",
        "- [Getting started](https://fixture.example.com/guides/start/): What an agent reads instead.",
        "- [More \\[about\\] it](https://fixture.example.com/guides/more/)",
        "",
      ].join("\n"),
    );
  });

  it("lists pages outside the navigation under Optional, and leaves translations out", () => {
    const { contentDir } = repo({});
    const site = parseSiteConfig({
      title: "T",
      nav: [{ page: "a" }],
      locales: { root: { label: "English", lang: "en" }, fr: { label: "Français" } },
    });
    const pages = [page("a", "A"), page("z", "Z"), page("b", "B"), page("fr/a", "A (fr)")];
    // Without a url, the links are site paths.
    expect(llmsTxt({ site, pages, contentDir })).toBe(
      [
        "# T",
        "",
        "Every page's full text, in one file: [llms-full.txt](/llms-full.txt)",
        "",
        "## Pages",
        "",
        "- [A](/a/)",
        "",
        "## Optional",
        "",
        "- [B](/b/)",
        "- [Z](/z/)",
        "",
      ].join("\n"),
    );
  });

  it("adds site.json's sections after the navigation's", () => {
    const { contentDir } = repo({});
    const site = parseSiteConfig({
      title: "T",
      url: "https://t.example.com",
      nav: [{ page: "a" }],
      llms: {
        sections: [
          {
            title: "Elsewhere",
            links: [
              { link: "https://example.com/spec", label: "Spec", description: "The format." },
              { link: "/a/#usage", label: "Usage" },
            ],
          },
        ],
      },
    });
    expect(llmsTxt({ site, pages: [page("a", "A")], contentDir })).toContain(
      [
        "## Pages",
        "",
        "- [A](https://t.example.com/a/)",
        "",
        "## Elsewhere",
        "",
        "- [Spec](https://example.com/spec): The format.",
        "- [Usage](https://t.example.com/a/#usage)",
        "",
      ].join("\n"),
    );
  });
});

describe("llms-full.txt", () => {
  it("holds every page's Markdown in the order of llms.txt, cells' code kept", () => {
    const { contentDir, repoRoot } = repo({});
    const site = parseSiteConfig({
      title: "Fixture",
      description: "A site the tests build",
      url: "https://fixture.example.com",
      nav: [{ page: "b" }],
    });
    const pages = [
      page("a", "Alpha", { body: "Outside the navigation.\n" }),
      page("b", "Beta", {
        description: "The second page.",
        // A page titled by its first heading: the heading is not repeated.
        body: "# Beta\n\nThe size is ${size}.\n\n```js cell echo\nconst size = 3;\n```\n",
      }),
    ];
    expect(llmsFullTxt({ site, pages, contentDir, repoRoot })).toBe(
      [
        "# Fixture",
        "",
        "> A site the tests build",
        "",
        "# Beta",
        "",
        "URL: https://fixture.example.com/b/",
        "",
        "> The second page.",
        "",
        "The size is ${size}.",
        "",
        "```js cell echo",
        "const size = 3;",
        "```",
        "",
        "# Alpha",
        "",
        "URL: https://fixture.example.com/a/",
        "",
        "Outside the navigation.",
        "",
      ].join("\n"),
    );
  });

  it("points links at the site, never inside code, and shows a src fence's file", () => {
    const { contentDir, repoRoot } = repo({
      "site/content/guide.md": "",
      "site/content/other.md": "",
      "packages/core/src/counter.ts": "export const n = 1;\n",
    });
    const site = parseSiteConfig({ title: "T", url: "https://t.example.com" });
    const body = [
      "See [the other page](./other.md#setup), [home](/) and [GitHub](https://github.com).",
      '<a href="other.md">other</a>',
      "",
      '```ts src="packages/core/src/counter.ts"',
      "```",
      "",
      "```md",
      "[kept](./other.md)",
      "```",
    ].join("\n");
    const pages = [
      page("guide", "Guide", { body, file: join(contentDir, "guide.md") }),
      page("other", "Other", { file: join(contentDir, "other.md") }),
    ];
    const text = llmsFullTxt({ site, pages, contentDir, repoRoot });
    expect(text).toContain(
      "See [the other page](https://t.example.com/other/#setup), [home](https://t.example.com/) and [GitHub](https://github.com).",
    );
    expect(text).toContain('<a href="https://t.example.com/other/">other</a>');
    expect(text).toContain(
      ['```ts title="packages/core/src/counter.ts"', "export const n = 1;", "```"].join("\n"),
    );
    expect(text).toContain(["```md", "[kept](./other.md)", "```"].join("\n"));
  });

  it("covers the default language when it is not root", () => {
    const { contentDir } = repo({});
    const site = parseSiteConfig({
      title: "T",
      nav: [{ page: "en/guide" }],
      locales: { en: { label: "English" }, fr: { label: "Français" } },
      defaultLocale: "en",
    });
    const pages = [page("en/guide", "Guide"), page("fr/guide", "Guide (fr)")];
    const text = llmsTxt({ site, pages, contentDir });
    expect(text).toContain("- [Guide](/en/guide/)");
    expect(text).not.toContain("fr/guide");
  });

  it("encodes the characters that would end or split a link", () => {
    const { contentDir } = repo({});
    const site = parseSiteConfig({ title: "T", nav: [{ page: "a(b)" }, { page: "my page" }] });
    const text = llmsTxt({
      site,
      pages: [page("a(b)", "AB"), page("my page", "Mine")],
      contentDir,
    });
    expect(text).toContain("- [AB](/a%28b%29/)");
    expect(text).toContain("- [Mine](/my%20page/)");
  });
});

describe("a page's lead", () => {
  it("summarizes, in llms.txt, a page with neither agentSummary nor description", () => {
    const { contentDir } = repo({});
    const site = parseSiteConfig({
      title: "Fixture",
      url: "https://fixture.example.com",
      nav: [{ page: "modules/kernel" }, { page: "modules/plain" }],
    });
    const readme = [
      "# @fixture/kernel",
      "",
      "The model **every** fragment builds on: see [the guide](../guide.md)",
      "and ![a logo](logo.png)<br>its `tokens`.",
      "",
      "## Provides",
    ].join("\n");
    const pages = [
      page("modules/kernel", "@fixture/kernel", { body: readme }),
      page("modules/plain", "Plain", { body: "# Plain\n\n- a list first\n" }),
    ];
    const txt = llmsTxt({ site, pages, contentDir });
    expect(txt).toContain(
      "- [@fixture/kernel](https://fixture.example.com/modules/kernel/): The model every fragment builds on: see the guide and its `tokens`.",
    );
    expect(txt).toContain("- [Plain](https://fixture.example.com/modules/plain/)\n");
    // llms-full.txt holds the paragraph itself, so it is not repeated as the summary.
    const full = llmsFullTxt({ site, pages, contentDir, repoRoot: contentDir });
    expect(full).not.toContain("> The model");
  });

  it("is the first paragraph after the title, else none", () => {
    expect(leadParagraph("\n# T\n\nOne\ntwo.\n\nThree.")).toBe("One two.");
    expect(leadParagraph("Untitled first.\n\nSecond.")).toBe("Untitled first.");
    expect(leadParagraph("# T\n\n```ts\ncode\n```")).toBeUndefined();
    expect(leadParagraph("# T\n\n<div>html</div>")).toBeUndefined();
    expect(leadParagraph("# T\n\n1. a list")).toBeUndefined();
    expect(leadParagraph("")).toBeUndefined();
    // A placeholder in a code span is kept; a tag outside one goes.
    expect(
      leadParagraph("# T\n\nThe sidecar `<id>.l10n` at `/peers/<peer>/`,<br/> <em>here</em>."),
    ).toBe("The sidecar `<id>.l10n` at `/peers/<peer>/`, here.");
    expect(leadParagraph("# T\n\nA lead <!-- a note --> ends.")).toBe("A lead ends.");
  });

  it("skips MDX imports, setext titles and a badge line", () => {
    expect(leadParagraph("import X from './x.astro';\n\n# T\n\nLead.")).toBe("Lead.");
    expect(leadParagraph("Title\n=====\n\nLead para.")).toBe("Lead para.");
    expect(leadParagraph("# T\n\nSub\n---\n\nLead")).toBeUndefined();
    expect(leadParagraph("# T\n\n[![CI](a.svg)](b) [![npm](c.svg)](d)\n\nReal lead.")).toBe(
      "Real lead.",
    );
    expect(leadParagraph("# T\n\n    code block")).toBeUndefined();
    expect(leadParagraph("# T\n\n[ref]: https://x")).toBeUndefined();
  });

  it("takes a lead that starts with emphasis, but not a list or a rule", () => {
    expect(leadParagraph("# T\n\n**Bold** start.")).toBe("Bold start.");
    expect(leadParagraph("# T\n\n*Italic* start.")).toBe("*Italic* start.");
    expect(leadParagraph("# T\n\n- item")).toBeUndefined();
    expect(leadParagraph("# T\n\n* item")).toBeUndefined();
    expect(leadParagraph("# T\n\n+ item")).toBeUndefined();
    expect(leadParagraph("# T\n\n***")).toBeUndefined();
    expect(leadParagraph("# T\n\n- - -")).toBeUndefined();
  });
});
