// Seam 2 over the prototype's demo project (its test/verify.ts checks for live cells, data,
// snippets, repository files and navigation): the site the Node `build` CLI writes, opened in
// Chromium, served with its `_headers` applied. Every page loads with no failed cell, no console
// error, no CSP violation and nothing fetched off-origin;
// inputs drive dependent cells; React components keep their state; charts and tables render from
// data; dark mode and phone width work.
//
// Set SITE_SCREENSHOTS=<path prefix> (for example `shots/demo-`) to keep a screenshot of every page,
// in light and dark mode and at phone width.
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoFiles } from "../test/demo-fixture.ts";
import { headersFor, parseHeaders } from "./headers.ts";
import { isStatistics, stubStatistics } from "./statistics-stub.ts";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "../src/hosts/cli.ts");
const work = mkdtempSync(join(tmpdir(), "site-generator-demo-"));
const project = join(work, "project");
const out = join(work, "out");
const shots = process.env.SITE_SCREENSHOTS;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".csv": "text/csv",
};
let server: Server;
let origin: string;
let browser: Browser;
let build: { pages: { slug: string; title: string; cells: unknown[] }[] };

beforeAll(async () => {
  // A page of wide prose content (a many-column table, a long code line, a long inline code
  // span, a large image) that must not make a phone scroll sideways.
  const wide = {
    "site/pages/guide/wide.md": [
      "---",
      "title: Wide content",
      "description: Tables, code and images wider than a phone.",
      "---",
      "",
      `| ${Array.from({ length: 12 }, (_, i) => `column ${i}`).join(" | ")} |`,
      `|${"---|".repeat(12)}`,
      `| ${Array.from({ length: 12 }, () => "a cell with several words").join(" | ")} |`,
      "",
      "```sh",
      `npx some-command ${"--a-long-option=value ".repeat(12)}`,
      "```",
      "",
      `Inline: \`${"averyveryverylongidentifier".repeat(4)}\`.`,
      "",
      `Plain text: ${"(createWebSocketClass(serviceWorkerConnector()))(url)".repeat(2)}.`,
      "",
      "![A wide picture](./wide.svg)",
      "",
    ].join("\n"),
    "site/pages/guide/wide.svg":
      '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="200"><rect width="1600" height="200" fill="#88f"/></svg>',
  };
  for (const [path, text] of Object.entries({ ...demoFiles(), ...wide })) {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), text);
  }
  await promisify(execFile)(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", cli, "build", project, "--out", out],
    { cwd: here },
  );
  build = JSON.parse(readFileSync(join(out, "build.json"), "utf8"));
  const headerRules = parseHeaders(readFileSync(join(out, "_headers"), "utf8"));
  server = createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    let path = join(out, urlPath);
    try {
      if (statSync(path).isDirectory()) path = join(path, "index.html");
      const body = readFileSync(path);
      const type = TYPES[extname(path)] ?? "application/octet-stream";
      res.writeHead(200, headersFor(headerRules, urlPath, type));
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  browser = await chromium.launch();
}, 300_000);

afterAll(async () => {
  await browser?.close();
  server?.close();
  rmSync(work, { recursive: true, force: true });
});

interface Opened {
  page: Page;
  errors: string[];
  offOrigin: string[];
}

async function open(
  slug: string,
  o: { colorScheme?: "light" | "dark"; width?: number } = {},
): Promise<Opened> {
  const context = await browser.newContext({
    viewport: { width: o.width ?? 1280, height: o.width ? 844 : 900 },
    deviceScaleFactor: 2,
    colorScheme: o.colorScheme ?? "light",
  });
  const page = await context.newPage();
  await stubStatistics(page);
  const errors: string[] = [];
  const offOrigin: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`),
    ),
  );
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith(origin) && !u.startsWith("data:") && !isStatistics(u)) offOrigin.push(u);
  });
  await page.goto(`${origin}/${slug}${slug ? "/" : ""}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  return { page, errors, offOrigin };
}

async function expectHealthy(slug: string, { page, errors, offOrigin }: Opened) {
  expect(await page.locator(".observablehq--error, .cell-error").allTextContents()).toEqual([]);
  expect(errors).toEqual([]);
  expect(offOrigin).toEqual([]);
  const cells = build.pages.find((p) => p.slug === slug)?.cells.length;
  expect(await page.locator("main .cell").count()).toBe(cells);
}

async function screenshot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}${name}.png`, fullPage: true });
}

const text = async (page: Page, id: string) =>
  (await page.getByTestId(id).first().textContent())?.trim();

describe("every page of the demo project", () => {
  it("loads with no failed cell, no error and nothing fetched off-origin", async () => {
    expect(build.pages.map((p) => p.slug).sort()).toEqual([
      "",
      "changelog",
      "glossary",
      "guide/data",
      "guide/getting-started",
      "guide/live-cells",
      "guide/wide",
      "readme",
    ]);
    for (const p of build.pages) {
      const opened = await open(p.slug);
      await expectHealthy(p.slug, opened);
      expect(await opened.page.title()).toMatch(new RegExp(`^${p.title}`));
      if (p.slug !== "guide/live-cells")
        await screenshot(opened.page, p.slug.replace(/\//g, "-") || "home");
      await opened.page.context().close();
    }
  });
});

describe("live cells", () => {
  it("Generators.now ticks on the home page", async () => {
    const { page } = await open("");
    const a = Number(await text(page, "alive"));
    await expect.poll(async () => Number(await text(page, "alive"))).toBeGreaterThan(a);
    await page.context().close();
  });

  it("the standard library's React, ReactDOM and JSX load with their named exports", async () => {
    const { page } = await open("guide/live-cells");
    expect(await text(page, "stdlib-react")).toMatch(/^React 19\.\S+: function, function$/);
    await page.context().close();
  });

  it("a ts cell imports the workspace package; the snippet is cut from its source", async () => {
    const { page } = await open("guide/getting-started");
    expect(await page.locator("main").textContent()).toContain("Hello, site generator!");
    expect(await page.locator("figure.snippet pre code").first().textContent()).toContain(
      "export function greet",
    );
    await page.context().close();
  });

  it("inputs drive js, ts, jsx and tsx cells; the site component keeps its own state", async () => {
    const opened = await open("guide/live-cells");
    const { page } = opened;
    await expectHealthy("guide/live-cells", opened);
    expect(await text(page, "greeting")).toBe("Hello, world!");
    expect(await text(page, "fib-list")).toBe("0, 1, 1, 2, 3");
    expect(await text(page, "card-value")).toBe("3");
    const counter = page.getByTestId("counter").getByRole("button").first();
    expect(await counter.textContent()).toBe("Clicked 5 times");
    await screenshot(page, "guide-live-cells");

    const range = page.locator('input[type="range"]').first();
    await range.fill("10");
    await range.dispatchEvent("input");
    const name = page.locator('input[type="text"]').first();
    await name.fill("statewalker");
    await name.dispatchEvent("input");
    await expect.poll(() => text(page, "fib-list")).toMatch(/21, 34$/);
    await expect.poll(() => text(page, "card-value")).toBe("34");
    await expect.poll(() => text(page, "greeting")).toBe("Hello, statewalker!");
    await expect.poll(() => counter.textContent()).toBe("Clicked 10 times");
    await counter.click();
    await counter.click();
    expect(await counter.textContent()).toBe("Clicked 12 times");
    expect(await text(page, "fib")).toBe("fib: 144");
    await screenshot(page, "guide-live-cells-after");
    await page.context().close();
  });
});

describe("data", () => {
  it("charts and tables render from site/data; a radio filters them; the loader's result loads", async () => {
    const { page } = await open("guide/data");
    expect(await page.locator("main svg[class*=plot]").count()).toBeGreaterThanOrEqual(1);
    const rows = () => page.locator("main table tbody tr").count();
    expect(await rows()).toBe(8);
    await page.getByLabel("north").check();
    await expect.poll(rows).toBe(4);
    expect(await text(page, "built-at")).toMatch(/^\d{4}-\d\d-\d\dT/);
    await page.context().close();
  });
});

describe("themes and widths", () => {
  it("dark mode renders the live cells page with no error", async () => {
    const opened = await open("guide/live-cells", { colorScheme: "dark" });
    await expectHealthy("guide/live-cells", opened);
    expect(
      await opened.page.evaluate(() => document.documentElement.classList.contains("dark")),
    ).toBe(true);
    await screenshot(opened.page, "guide-live-cells-dark");
    await opened.page.context().close();
    const data = await open("guide/data", { colorScheme: "dark" });
    await screenshot(data.page, "guide-data-dark");
    await data.page.context().close();
  });

  it("pages have no horizontal scroll at phone width", async () => {
    for (const slug of ["", "guide/live-cells", "guide/data", "guide/wide"]) {
      const opened = await open(slug, { width: 390 });
      await expectHealthy(slug, opened);
      const overflow = await opened.page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      expect(overflow, slug || "/").toBeLessThanOrEqual(0);
      await screenshot(opened.page, `${slug.replace(/\//g, "-") || "home"}-phone`);
      await opened.page.context().close();
    }
  });
});
