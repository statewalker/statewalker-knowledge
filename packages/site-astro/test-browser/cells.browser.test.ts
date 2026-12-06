import type { Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copyFixture } from "../test/support.ts";
import { buildCli, launch, serve, visit } from "./support.ts";

describe("cells in a built site", () => {
  let site: ReturnType<typeof copyFixture>;
  let server: Awaited<ReturnType<typeof serve>>;
  let browser: Browser;
  beforeAll(async () => {
    site = copyFixture("cells");
    buildCli(site.dir);
    server = await serve("preview", site.dir);
    browser = await launch();
  });
  afterAll(async () => {
    await browser?.close();
    server?.stop();
    site?.done();
  });

  it("runs dependent cells, an input, d3, a local TSX component and a worker", async () => {
    const { page, errors, outside } = await visit(browser, server.origin, "/live/");
    await page.locator(".total").waitFor();
    expect(await page.locator(".total").textContent()).toBe("total 6");
    await page.locator(".squared").waitFor();
    expect(await page.locator(".squared").textContent()).toBe("squared 9");
    expect(await page.locator("button.counter").textContent()).toBe("count 3");
    await page.locator("button.counter").click();
    expect(await page.locator("button.counter").textContent()).toBe("count 4");
    // `${…}` in prose, one of them holding braces.
    expect(await page.locator("main").textContent()).toContain("The size is 3 and the sum is 6.");
    // The input drives every cell that reads it.
    await page.locator('input[type="number"]').fill("5");
    await page.locator('input[type="number"]').dispatchEvent("input");
    await expect.poll(() => page.locator(".total").textContent()).toBe("total 15");
    await expect.poll(() => page.locator(".squared").textContent()).toBe("squared 25");
    // The echoed cell's source is shown as code.
    expect(await page.locator("main pre").first().textContent()).toContain("d3.sum(d3.range");
    expect(errors).toEqual([]);
    expect(outside).toEqual([]);
    await page.close();
  });

  it("leaves a plain js fence as static code", async () => {
    const { page, errors } = await visit(browser, server.origin, "/static/");
    expect(await page.locator("main pre").textContent()).toContain('throw new Error("never run");');
    expect(await page.locator("sw-cells").count()).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  });
});

describe("a cell's error in dev", () => {
  it("names the Markdown file and line in its stack", async () => {
    const site = copyFixture("cells");
    const server = await serve("dev", site.dir);
    const browser = await launch();
    try {
      const { page, errors } = await visit(browser, server.origin, "/broken/");
      await expect.poll(() => errors.length, { timeout: 30_000 }).toBeGreaterThan(0);
      const error = errors.find((e) => e.includes("boom from the fixture")) ?? errors.join("\n");
      // The throw is on line 7 of content/broken.md.
      expect(error).toMatch(/content\/broken\.md\.js[^\s:]*:7:\d+/);
      // The cell shows the error in place.
      expect(await page.locator(".sw-cell").textContent()).toContain("boom from the fixture");
    } finally {
      await browser.close();
      server.stop();
      site.done();
    }
  });
});
