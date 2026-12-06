// `sw-site check`: build the site, check its links, then open every page in Chromium, wait for
// its cells, run the site's own page actions (`site.json` `check`), and report each cell error,
// console error, uncaught error, request that leaves the site or fails, and hook failure.
import { createReadStream, existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser, BrowserContext, Page } from "playwright";
import { buildSite, type SiteOptions } from "../index.ts";
import { readSiteConfig } from "../site-config.ts";
import { checkLinks, fileOf, htmlPages, type Problem } from "./links.ts";

export type { Problem } from "./links.ts";
export { checkLinks, htmlPages } from "./links.ts";

/** A check that cannot start: nothing to check, or a bad option. */
export class CheckError extends Error {
  override name = "CheckError";
}

/** What the site's check module's default export gets for each page. */
export interface CheckContext {
  /** The open page, its cells run. */
  page: Page;
  /** The page's path on the site (`/guide/`). */
  path: string;
  /** The page's full URL on the local server. */
  url: string;
}

export type CheckHook = (context: CheckContext) => unknown;

export interface CheckOptions
  extends Pick<SiteOptions, "siteDir" | "design" | "outDir" | "logLevel"> {
  /** Build first (default); `false` checks what `outDir` already holds. */
  build?: boolean;
  /** How long a page may take to load and run its cells, in ms (default 30 000). */
  timeout?: number;
  /** Pages open at once (default 4). */
  concurrency?: number;
  /** Called with each page as it is checked. */
  onPage?: (path: string, problems: Problem[]) => void;
}

export interface CheckReport {
  ok: boolean;
  /** Every page checked. */
  pages: string[];
  problems: Problem[];
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".pf_meta": "application/octet-stream",
};

/** Serves a built site on a free local port, as a static host would. */
function serveStatic(outDir: string): Promise<{ origin: string; server: Server }> {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    const file = fileOf(outDir, path);
    if (!file) {
      const notFound = fileOf(outDir, "/404.html");
      res.writeHead(404, { "content-type": TYPES[".html"] });
      if (notFound) createReadStream(notFound).pipe(res);
      else res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  return new Promise((done) =>
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      done({ origin: `http://127.0.0.1:${port}`, server });
    }),
  );
}

async function launchChromium(): Promise<Browser> {
  const { chromium } = await import("playwright");
  try {
    return await chromium.launch();
  } catch (error) {
    throw new Error(
      `sw-site check needs Chromium: run \`npx playwright install chromium\` (${(error as Error).message.split("\n")[0]})`,
    );
  }
}

/** Opens one page and reports what went wrong on it. */
async function checkPage(
  context: BrowserContext,
  origin: string,
  path: string,
  hook: CheckHook | undefined,
  timeout: number,
): Promise<Problem[]> {
  const problems: Problem[] = [];
  const add = (kind: Problem["kind"], message: string) =>
    problems.push({ page: path, kind, message });
  const consoleErrors: string[] = [];
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  page.on("console", (m) => {
    // A resource that did not load is reported as its request (refused or failed) instead.
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource"))
      consoleErrors.push(m.text());
  });
  // Nothing leaves the site: every other request is recorded and refused.
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || /^(data|blob):/.test(url)) return route.continue();
    add("outside-request", url);
    return route.abort("blockedbyclient");
  });
  page.on("pageerror", (e) => add("page-error", e.message));
  page.on("requestfailed", (r) => {
    if (r.url().startsWith(origin)) add("failed-request", `${r.url()} (${r.failure()?.errorText})`);
  });
  page.on("response", (r) => {
    // The 404 page itself answers 404, as it should.
    if (
      r.status() >= 400 &&
      r.url().startsWith(origin) &&
      !(path === "/404.html" && r.request().isNavigationRequest())
    )
      add("failed-request", `${r.url()} (${r.status()})`);
  });
  const url = origin + path;
  try {
    await page.goto(url, { waitUntil: "load", timeout });
    await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
    await page
      .waitForFunction(() => !document.querySelector(".sw-cell--pending"), undefined, { timeout })
      .catch(() => add("cell", "a cell was still pending when the check gave up"));
    const cellErrors = await page.$$eval(".sw-cell", (cells) =>
      cells
        .filter(
          (c) => c.classList.contains("sw-cell--error") || c.querySelector(".observablehq--error"),
        )
        .map((c) => ({
          at: (c as HTMLElement).dataset.source ?? "",
          text: (c.textContent ?? "").replace(/\s+/g, " ").trim(),
        })),
    );
    for (const e of cellErrors)
      add("cell", e.text.startsWith(e.at) || !e.at ? e.text : `${e.at}: ${e.text}`);
    if (hook) {
      try {
        await hook({ page, path, url });
        await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
      } catch (error) {
        add("check-hook", String((error as Error)?.message ?? error));
      }
    }
    // A cell's error is reported once, as the cell's, not again as the console message it logs.
    for (const text of consoleErrors)
      if (!cellErrors.some((e) => e.text && (text.includes(e.text) || e.text.includes(text))))
        add("console", text);
  } catch (error) {
    add("page-error", `could not open the page: ${(error as Error).message.split("\n")[0]}`);
  } finally {
    await page.close();
  }
  return problems;
}

/** Builds (unless `build: false`), then checks every page of the site. */
export async function checkSite(options: CheckOptions): Promise<CheckReport> {
  const siteDir = resolve(options.siteDir);
  const site = readSiteConfig(siteDir);
  const timeout = options.timeout ?? 30_000;
  if (!(timeout > 0)) throw new CheckError("--timeout must be a positive number of milliseconds");
  let outDir = options.outDir ? resolve(options.outDir) : join(siteDir, "dist");
  if (options.build !== false) outDir = (await buildSite({ ...options, siteDir })).outDir;
  else if (!existsSync(outDir))
    throw new CheckError(`no build at ${outDir}: run sw-site build, or check without --no-build`);
  const hook = site.check
    ? ((await import(pathToFileURL(resolve(siteDir, site.check)).href)).default as CheckHook)
    : undefined;
  if (site.check && typeof hook !== "function")
    throw new Error(`sw-site check: ${site.check} has no default export function`);

  const pages = htmlPages(outDir);
  // Nothing checked must never pass: a wrong --out would turn CI green.
  if (pages.length === 0) throw new CheckError(`no pages in ${outDir}`);
  const problems: Problem[] = checkLinks(outDir);
  const { origin, server } = await serveStatic(outDir);
  const browser = await launchChromium().catch((error) => {
    server.close();
    throw error;
  });
  try {
    const context = await browser.newContext();
    const queue = [...pages];
    const lane = async () => {
      for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
        const found = await checkPage(context, origin, path, hook, timeout);
        problems.push(...found);
        options.onPage?.(path, found);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, options.concurrency ?? 4) }, lane));
  } finally {
    await browser.close();
    server.close();
  }
  problems.sort((a, b) =>
    a.page === b.page ? a.kind.localeCompare(b.kind) : a.page.localeCompare(b.page),
  );
  return { ok: problems.length === 0, pages, problems };
}
