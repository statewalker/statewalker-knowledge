import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSite } from "../src/index.ts";
import { parseSiteConfig } from "../src/site-config.ts";
import { copyFixture, mainText, read } from "./support.ts";

const SITE = "https://blog-fixture.example.com";

/** The `<item>` of the RSS feed whose title is `title`. */
const rssItem = (rss: string, title: string) =>
  [...rss.matchAll(/<item>[\s\S]*?<\/item>/g)]
    .map((m) => m[0])
    .find((item) => item.includes(`<title>${title}</title>`)) ?? "";

// statewalker-root#579: `site.json` `blog` adds starlight-blog; posts stay plain Markdown.
describe("a site with a blog", () => {
  let site: ReturnType<typeof copyFixture>;
  let out: string;
  beforeAll(async () => {
    site = copyFixture("blog");
    out = (await buildSite({ siteDir: site.dir, logLevel: "error" })).outDir;
  });
  afterAll(() => site.done());

  it("builds the post list, the posts, tag and author pages", () => {
    for (const page of [
      "blog/index.html",
      "blog/first-post/index.html",
      "blog/second-post/index.html",
      "blog/tags/cells/index.html",
      "blog/tags/kit/index.html",
      "blog/authors/ada-lovelace/index.html",
    ])
      expect(existsSync(join(out, page)), page).toBe(true);
    const list = mainText(read(join(out, "blog/index.html")));
    // Newest first.
    expect(list.indexOf("Second post")).toBeLessThan(list.indexOf("First post"));
    expect(list).toContain("The second post's excerpt.");
  });

  it("writes an RSS feed with each post's full content and absolute links", () => {
    const rss = read(join(out, "blog/rss.xml"));
    expect(rss).toContain("<channel><title>Blog Fixture | Fixture Blog</title>");
    const first = rssItem(rss, "First post");
    expect(first).toContain(`<link>${SITE}/blog/first-post/</link>`);
    expect(first).toContain("<content:encoded>");
    expect(first).toContain("A post with a cell that runs on its page.");
    // Cells do not run in a feed: the item carries the cell's code.
    expect(first).toMatch(/const answer = 6 \* 7;/);
    expect(rssItem(rss, "Second post")).toContain(`<link>${SITE}/blog/second-post/</link>`);
  });

  it("shows a post's date, authors and tags, the cells' boot and the design together", () => {
    const html = read(join(out, "blog/first-post/index.html"));
    expect(html).toMatch(/<time[^>]*datetime="2026-11-01/);
    expect(mainText(html)).toContain("Ada Lovelace");
    expect(html).toContain('href="/blog/tags/cells/"');
    expect(html).toContain('href="/blog/tags/kit/"');
    // The cell is planned for the page (the kit's MarkdownContent), not left as a code block.
    expect(html).toMatch(/data-cell|sw-cell|observable/i);
    // The base design's ThemeProvider override is on the same page.
    expect(html).toContain('classList.toggle("dark"');
  });

  it("gives each post its canonical URL, og:type article and the feed link", () => {
    const html = read(join(out, "blog/first-post/index.html"));
    expect(html).toContain(`<link rel="canonical" href="${SITE}/blog/first-post/"`);
    expect(html).toMatch(/<meta property="og:type" content="article"/);
    expect(html).toMatch(
      new RegExp(
        `<link[^>]*rel="alternate"[^>]*href="${SITE}/blog/rss.xml"|<link[^>]*href="${SITE}/blog/rss.xml"[^>]*rel="alternate"`,
      ),
    );
  });

  it("gives a post one JSON-LD block, the blog's BlogPosting", () => {
    const html = read(join(out, "blog/first-post/index.html"));
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.[1]).toContain('"BlogPosting"');
    // A page outside the blog keeps the kit's TechArticle.
    expect(read(join(out, "about/index.html"))).toContain('"TechArticle"');
  });

  it("renders pages outside the blog as before", () => {
    const html = read(join(out, "about/index.html"));
    expect(mainText(html)).toContain("A page that is not a post.");
    expect(html).not.toContain("sl-blog-post-footer");
  });

  it("loses only the blog's routes when site.json drops the blog", async () => {
    const config = join(site.dir, "site.json");
    const { blog: _, ...rest } = JSON.parse(readFileSync(config, "utf8"));
    const post = join(site.dir, "content/blog/first-post.md");
    const before = read(post);
    writeFileSync(config, JSON.stringify(rest));
    const plain = (
      await buildSite({
        siteDir: site.dir,
        outDir: join(site.dir, "dist-plain"),
        logLevel: "error",
      })
    ).outDir;
    expect(existsSync(join(plain, "blog/first-post/index.html"))).toBe(true);
    for (const gone of ["blog/index.html", "blog/rss.xml", "blog/tags/kit/index.html"])
      expect(existsSync(join(plain, gone)), gone).toBe(false);
    expect(read(post)).toBe(before);
  });
});

describe("site.json blog", () => {
  const parse = (blog: unknown) => () => parseSiteConfig({ title: "T", blog });

  it("takes the blog's settings", () => {
    expect(
      parse({ prefix: "news", title: "News", postCount: 10, recentPostCount: 3 }),
    ).not.toThrow();
    expect(parse({})).not.toThrow();
  });

  it("refuses bad settings, naming the field", () => {
    expect(parse({ postCount: 0 })).toThrow(/blog\.postCount/);
    expect(parse({ authors: { ada: { title: "No name" } } })).toThrow(/blog\.authors\.ada\.name/);
    expect(parse({ prefix: "" })).toThrow(/blog\.prefix/);
    // Page ids are lower case: an upper-case prefix would match no post.
    expect(parse({ prefix: "News" })).toThrow(/blog\.prefix/);
    expect(parse({ pagesize: 3 })).toThrow(/blog/);
  });
});
