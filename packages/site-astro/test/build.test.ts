import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSite } from "../src/index.ts";
import { builtCss, copyFixture, fixtures, mainText, read } from "./support.ts";

describe("sw-site build", () => {
  let site: ReturnType<typeof copyFixture>;
  let out: string;
  beforeAll(async () => {
    site = copyFixture("basic");
    out = (await buildSite({ siteDir: site.dir, logLevel: "error" })).outDir;
  });
  afterAll(() => site.done());

  it("writes the pages of content/ under <site>/dist", () => {
    expect(out).toBe(join(site.dir, "dist"));
    for (const page of ["index.html", "guides/start/index.html", "guides/more/index.html"])
      expect(existsSync(join(out, page)), page).toBe(true);
  });

  it("titles a page by its first heading when it has no front-matter title", () => {
    const html = read(join(out, "guides/start/index.html"));
    expect(html).toMatch(/<title>Getting started \| Fixture Site<\/title>/);
    expect(mainText(html)).toContain("The first guide says hello from the fixture.");
    // Starlight shows the title as the page's heading: the body's own heading is dropped.
    expect(html.match(/<h1\b/g)?.length).toBe(1);
    expect(html).not.toContain("sl-heading-wrapper level-h1");
  });

  it("renders Starlight's asides in site content", () => {
    expect(read(join(out, "guides/start/index.html"))).toMatch(/class="starlight-aside[^"]*note/);
  });

  it("builds the sidebar from site.json nav: groups, labels, badges, links", () => {
    const html = read(join(out, "guides/more/index.html"));
    const sidebar = /<nav[^>]*aria-label="Main"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
    expect(sidebar).toContain("Guides");
    expect(sidebar).toContain('href="/guides/start/"');
    expect(sidebar).toMatch(/sl-badge[^>]*tip[\s\S]*?new/);
    expect(sidebar).toContain(">More<");
    expect(sidebar).toContain('href="https://example.com/elsewhere"');
    // `dir` lists a content folder's pages.
    expect(sidebar).toMatch(/All guides[\s\S]*More about the fixture/);
  });

  it("maps kind: landing to a splash page with a hero", () => {
    const html = read(join(out, "index.html"));
    expect(html).toContain("Pages from a site folder: content only.");
    expect(html).toContain('href="/guides/start/"');
    expect(html).not.toMatch(/aria-label="Main"/);
  });

  it("builds the translations, the language picker and the site's UI strings", () => {
    const fr = read(join(out, "fr/guides/start/index.html"));
    expect(fr).toMatch(/<html[^>]*lang="fr"/);
    expect(mainText(fr)).toContain("Le premier guide dit bonjour.");
    expect(fr).toContain("Chercher dans le site");
    expect(fr).toContain("Français");
    // A page with no translation falls back to the default language, under the locale's path.
    expect(existsSync(join(out, "fr/guides/more/index.html"))).toBe(true);
  });

  it("links the repository from site.json repo", () => {
    expect(read(join(out, "guides/more/index.html"))).toContain(
      'href="https://github.com/statewalker/fixture"',
    );
  });

  it("links each page to its file in the repository's site folder", () => {
    expect(read(join(out, "guides/start/index.html"))).toContain(
      'href="https://github.com/statewalker/fixture/edit/main/site/content/guides/start.md"',
    );
    expect(read(join(out, "fr/guides/start/index.html"))).toContain(
      'href="https://github.com/statewalker/fixture/edit/main/site/content/fr/guides/start.md"',
    );
  });

  it("adds no blog without site.json blog: no routes, feed, post parts or cell sources", () => {
    expect(existsSync(join(out, "blog"))).toBe(false);
    for (const page of ["index.html", "guides/start/index.html"]) {
      const html = read(join(out, page));
      expect(html).not.toContain("application/rss+xml");
      expect(html).not.toContain("sl-blog");
      expect(html).not.toContain("sw-cell-source");
    }
  });

  it("refuses an invalid site.json before Astro starts, naming the field", async () => {
    const bad = copyFixture("basic");
    try {
      writeFileSync(
        join(bad.dir, "site.json"),
        JSON.stringify({ title: "T", nav: [{ pgae: "" }] }),
      );
      await expect(buildSite({ siteDir: bad.dir, logLevel: "error" })).rejects.toThrow(/nav\[0\]/);
      expect(existsSync(join(bad.dir, "dist"))).toBe(false);
    } finally {
      bad.done();
    }
  });
});

describe("designs", () => {
  it("builds the same content under two designs: same text, each design's CSS", async () => {
    const site = copyFixture("basic");
    try {
      const base = (await buildSite({ siteDir: site.dir, logLevel: "error" })).outDir;
      const striped = (
        await buildSite({
          siteDir: site.dir,
          design: join(fixtures, "designs/stripes"),
          outDir: join(site.dir, "dist-stripes"),
          logLevel: "error",
        })
      ).outDir;
      for (const page of ["guides/start/index.html", "fr/guides/start/index.html"])
        expect(mainText(read(join(striped, page)))).toBe(mainText(read(join(base, page))));
      expect(builtCss(striped)).toContain("--fixture-stripes");
      expect(builtCss(base)).not.toContain("--fixture-stripes");
      // The base design: Starlight derived from shadcn/ui's tokens.
      expect(builtCss(base)).toMatch(/--sl-color-accent:\s*var\(--primary\)/);
    } finally {
      site.done();
    }
  });

  it("labels table cells for phones, under any design (statewalker/statewalker-root#600)", async () => {
    const site = copyFixture("basic");
    try {
      writeFileSync(
        join(site.dir, "content", "tables.md"),
        "# Tables\n\n| Host | Entry point |\n|---|---|\n| browser | `@x/browser` |\n\n|  |  |\n|---|---|\n| a | b |\n",
      );
      const out = (
        await buildSite({
          siteDir: site.dir,
          design: join(fixtures, "designs/stripes"),
          logLevel: "error",
        })
      ).outDir;
      const html = read(join(out, "tables/index.html"));
      expect(html).toContain('<td data-label="Host">browser</td>');
      // Below 64rem every table may scroll sideways in its box: the keyboard reaches each.
      expect(html.match(/<table tabindex="0">/g)?.length).toBe(2);
      // A wide table whose words do not fit is marked by the page script, and stays a scroll box.
      expect(html).toContain("sw-table-overflows");
      expect(html).toMatch(/<td data-label="Entry point"><code[^>]*>@x\/browser<\/code><\/td>/);
      // The phone layout ships with every design, not only the base one.
      expect(builtCss(out)).toContain("td[data-label]");
      // Room for Expressive Code's always-visible copy button on touch screens.
      expect(builtCss(out)).toMatch(/hover:\s*none[\s\S]*is-terminal/);
    } finally {
      site.done();
    }
  });

  it("uses the site's own design/ folder when site.json names none", async () => {
    const site = copyFixture("basic");
    try {
      const { cpSync } = await import("node:fs");
      cpSync(join(fixtures, "designs/stripes"), join(site.dir, "design"), { recursive: true });
      const out = (await buildSite({ siteDir: site.dir, logLevel: "error" })).outDir;
      expect(builtCss(out)).toContain("--fixture-stripes");
    } finally {
      site.done();
    }
  });

  it("refuses a design that overrides a component the kit reserves", async () => {
    const site = copyFixture("basic");
    try {
      await expect(
        buildSite({
          siteDir: site.dir,
          design: join(fixtures, "designs/greedy"),
          logLevel: "error",
        }),
      ).rejects.toThrow(/MarkdownContent/);
    } finally {
      site.done();
    }
  });

  it("refuses a design that site.json names but does not exist", async () => {
    const site = copyFixture("basic");
    try {
      const config = JSON.parse(read(join(site.dir, "site.json")));
      writeFileSync(join(site.dir, "site.json"), JSON.stringify({ ...config, design: "missing" }));
      await expect(buildSite({ siteDir: site.dir, logLevel: "error" })).rejects.toThrow(
        /design not found/,
      );
    } finally {
      site.done();
    }
  });
});

describe("notebook-kit's CDN imports of packages only the site installs", () => {
  // statewalker/statewalker-knowledge#81: notebook-kit's stdlib imports https://esm.sh/jszip; the
  // site installs jszip, the kit does not, so the bare `jszip` must resolve from the site.
  it("builds a cell site that installs jszip", async () => {
    const site = copyFixture("cells");
    try {
      const pkg = join(site.dir, "node_modules", "jszip");
      mkdirSync(pkg, { recursive: true });
      writeFileSync(
        join(pkg, "package.json"),
        JSON.stringify({ name: "jszip", version: "3.10.1", type: "module", main: "index.js" }),
      );
      writeFileSync(join(pkg, "index.js"), "export default class JSZip {}\n");
      writeFileSync(
        join(site.dir, "package.json"),
        JSON.stringify({ name: "fixture", private: true, dependencies: { jszip: "3.10.1" } }),
      );
      const { outDir } = await buildSite({ siteDir: site.dir, logLevel: "error" });
      expect(read(join(outDir, "live", "index.html"))).toContain("sw-cell");
    } finally {
      site.done();
    }
  }, 120_000);
});
