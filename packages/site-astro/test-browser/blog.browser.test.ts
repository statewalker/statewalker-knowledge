import { describe, expect, it } from "vitest";
import { checkSite } from "../src/check/index.ts";
import { copyFixture } from "../test/support.ts";
import { launch, serve, visit } from "./support.ts";

// statewalker-root#579: a post's cells run on its page, under the blog's post parts.
describe("a blog in a browser", () => {
  it("passes sw-site check, posts and blog pages included", async () => {
    const site = copyFixture("blog");
    try {
      const report = await checkSite({ siteDir: site.dir });
      expect(report.problems).toEqual([]);
      expect(report.pages).toEqual(
        expect.arrayContaining(["/blog/", "/blog/first-post/", "/blog/tags/kit/"]),
      );
    } finally {
      site.done();
    }
  });

  it("runs a post's cell in place of its code", async () => {
    const site = copyFixture("blog");
    const server = await serve("dev", site.dir);
    const browser = await launch();
    try {
      const { page, errors } = await visit(browser, server.origin, "/blog/first-post/");
      await page.waitForSelector(".post-cell");
      expect(await page.textContent(".post-cell")).toBe("cell answered 42");
      // The code kept for the feed is gone from the page, and was never shown.
      expect(await page.locator(".sw-cell-source").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
      server.stop();
      site.done();
    }
  });
});
