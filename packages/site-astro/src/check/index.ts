// `sw-site check`: build the site, check its links, then open every page in Chromium as the host
// serves it (`_headers`, its Content Security Policy included, and `_redirects`), wait for its
// cells, run the site's own page actions (`site.json` `check`), and report each cell error,
// console error, CSP violation, uncaught error, request that leaves the site or fails, hook
// failure, and page without the privacy link; then its accessibility (axe-core's WCAG A and AA
// rules, light and dark) and whether it fits a phone's width.
import { createReadStream, existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser, BrowserContext, Page } from "playwright";
import { generatedPublicDir } from "../generators.ts";
import { buildSite, type SiteOptions } from "../index.ts";
import { contentType } from "../mime.ts";
import { readSiteConfig } from "../site-config.ts";
import { analyticsSrc } from "../standard.ts";
import { checkAccessibility } from "./a11y.ts";
import { answerFor, type HostRules, hostRules } from "./host.ts";
import { checkLinks, checkLlms, fileOf, htmlPages, type Problem } from "./links.ts";

export type { Problem } from "./links.ts";
export { checkLinks, checkLlms, htmlPages } from "./links.ts";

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
  /**
   * Declares a problem this page has on purpose (an example that aborts a worker): a `console`
   * error, an uncaught `page-error`, an `a11y` finding or a `phone-width` one whose message
   * contains `message` (a string) or matches it (a RegExp) is not reported.
   */
  expect(kind: ExpectedKind, message: string | RegExp): void;
}

/** The problems a page may declare it has on purpose. */
export type ExpectedKind = "console" | "page-error" | "a11y" | "phone-width";

export type CheckHook = (context: CheckContext) => unknown;

export interface CheckOptions
  extends Pick<SiteOptions, "siteDir" | "design" | "outDir" | "logLevel" | "preview"> {
  /** Build first (default); `false` checks what `outDir` already holds. */
  build?: boolean;
  /** How long a page may take to load and run its cells, in ms (default 30 000). */
  timeout?: number;
  /** Pages open at once (default: two per core, at least four; `defaultConcurrency`). */
  concurrency?: number;
  /** Check each page's accessibility and phone width (default `true`). */
  a11y?: boolean;
  /** Called with each page as it is checked. */
  onPage?: (path: string, problems: Problem[]) => void;
}

export interface CheckReport {
  ok: boolean;
  /** Every page checked. */
  pages: string[];
  problems: Problem[];
}

/**
 * Serves a built site on a free local port, as the static host does: its `_headers` on every
 * answer, its `_redirects` before any file (`answerFor`).
 */
function serveStatic(
  outDir: string,
  rules: HostRules,
): Promise<{ origin: string; server: Server }> {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    const headers = rules.headersFor(path);
    const answer = answerFor(rules, path, (p) => fileOf(outDir, p));
    if (answer.kind === "redirect") {
      res.writeHead(answer.status, { ...headers, location: answer.to });
      res.end();
      return;
    }
    if (answer.kind === "not-found") {
      const notFound = fileOf(outDir, "/404.html");
      res.writeHead(404, { ...headers, "content-type": contentType("404.html") });
      if (notFound) createReadStream(notFound).pipe(res);
      else res.end("not found");
      return;
    }
    res.writeHead(200, { ...headers, "content-type": contentType(answer.file) });
    createReadStream(answer.file).pipe(res);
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

interface PageChecks {
  hook?: CheckHook;
  timeout: number;
  /** The statistics script's URL: answered with an empty script, never fetched or reported. */
  statistics?: string;
  /** The privacy page every page must link to. */
  privacy?: string;
  /**
   * HTML files the site serves as they are (its `public/` folder, its generators' served files):
   * not the site's pages, so they need no privacy link.
   */
  served: Set<string>;
  a11y: boolean;
}

/**
 * Opens one page and reports what went wrong on it. Each page gets a browser context of its own,
 * as a first visit: no storage, OPFS files or service workers another page left.
 */
async function checkPage(
  browser: Browser,
  origin: string,
  path: string,
  { hook, timeout, statistics, privacy, served, a11y }: PageChecks,
): Promise<Problem[]> {
  const problems: Problem[] = [];
  const add = (kind: Problem["kind"], message: string) =>
    problems.push({ page: path, kind, message });
  const consoleErrors: string[] = [];
  const expected: { kind: ExpectedKind; message: string | RegExp }[] = [];
  const context: BrowserContext = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  page.on("console", (m) => {
    // A resource that did not load is reported as its request (refused or failed) instead, and
    // a CSP violation as itself.
    if (
      m.type() === "error" &&
      !m.text().startsWith("Failed to load resource") &&
      !/Content Security Policy/.test(m.text())
    )
      consoleErrors.push(m.text());
  });
  // Every CSP violation, from the page's own `securitypolicyviolation` events.
  const violations = new Set<string>();
  await page.exposeFunction("__swSiteCspViolation", (text: string) => {
    if (!violations.has(text)) add("csp", text);
    violations.add(text);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      const at = e.sourceFile ? ` at ${e.sourceFile}:${e.lineNumber}` : "";
      (window as unknown as { __swSiteCspViolation(text: string): void }).__swSiteCspViolation(
        `${e.effectiveDirective} refused ${e.blockedURI || "(inline)"}${at}`,
      );
    });
  });
  // Nothing leaves the site: every other request is recorded and refused. The statistics
  // script, which the policy allows, gets an empty script.
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || /^(data|blob):/.test(url)) return route.continue();
    if (statistics && url === statistics)
      return route.fulfill({ status: 200, contentType: "text/javascript", body: "" });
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
    // `run` cells wait for their Run button: the last one releases every held cell of the page.
    const run = page.locator(".sw-run button:not(:disabled)");
    if (await run.count()) {
      await run.last().click();
      await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
    }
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
    if (privacy && !served.has(path)) {
      const linked = await page.$$eval(
        "a[href]",
        (links, href) => links.some((a) => a.getAttribute("href") === href),
        privacy,
      );
      if (!linked) add("privacy", `no link to the privacy page ${privacy}`);
    }
    if (hook) {
      try {
        await hook({
          page,
          path,
          url,
          expect: (kind, message) => {
            expected.push({ kind, message });
          },
        });
        await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
      } catch (error) {
        add("check-hook", String((error as Error)?.message ?? error));
      }
    }
    // Files the site serves as they are are a project's own pages, not the site's.
    if (a11y && !served.has(path)) problems.push(...(await checkAccessibility(page, path)));
    // A cell's error is reported once, as the cell's, not again as the console message it logs.
    for (const text of consoleErrors)
      if (!cellErrors.some((e) => e.text && (text.includes(e.text) || e.text.includes(text))))
        add("console", text);
  } catch (error) {
    add("page-error", `could not open the page: ${(error as Error).message.split("\n")[0]}`);
  } finally {
    await context.close();
  }
  const isExpected = (p: Problem) =>
    expected.some(
      (e) =>
        e.kind === p.kind &&
        (typeof e.message === "string" ? p.message.includes(e.message) : e.message.test(p.message)),
    );
  return problems.filter((p) => !isExpected(p));
}

/** A build is a preview when its `_headers` keep search engines away. */
const isPreviewBuild = (rules: HostRules) =>
  /noindex/.test(rules.headersFor("/")["x-robots-tag"] ?? "");

/**
 * Pages to open at once: two per core, at least four. A page mostly waits on its cells and on
 * the browser, so one per core leaves the cores idle (cellb.dev's 395 pages: 238 s with 4 lanes,
 * 182 s with 8 on 4 cores, no faster with more).
 */
export function defaultConcurrency(cores = availableParallelism()): number {
  return Math.max(4, 2 * cores);
}

/** Builds (unless `build: false`), then checks every page of the site. */
export async function checkSite(options: CheckOptions): Promise<CheckReport> {
  const siteDir = resolve(options.siteDir);
  const site = readSiteConfig(siteDir);
  const timeout = options.timeout ?? 30_000;
  if (!(timeout > 0)) throw new CheckError("--timeout must be a positive number of milliseconds");
  const concurrency = options.concurrency ?? defaultConcurrency();
  if (!(Number.isInteger(concurrency) && concurrency > 0))
    throw new CheckError("--concurrency must be a positive whole number");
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
  const problems: Problem[] = [...checkLinks(outDir), ...checkLlms(outDir, site)];
  const rules = hostRules(outDir);
  // The host answers `_redirects` before files: a page a redirect covers is never served.
  const opened = pages.filter((page) => {
    const answer = answerFor(rules, page, (p) => fileOf(outDir, p));
    if (answer.kind !== "redirect") return true;
    problems.push({
      page,
      kind: "redirected",
      message: `never served: _redirects sends it to ${answer.to} (${answer.status})`,
    });
    return false;
  });
  const checks: PageChecks = {
    hook,
    timeout,
    statistics: analyticsSrc(site, isPreviewBuild(rules)),
    privacy: site.privacy,
    a11y: options.a11y !== false,
    served: new Set(
      [join(siteDir, "public"), generatedPublicDir(siteDir)].flatMap((dir) =>
        existsSync(dir) ? htmlPages(dir) : [],
      ),
    ),
  };
  const { origin, server } = await serveStatic(outDir, rules);
  const browser = await launchChromium().catch((error) => {
    server.close();
    throw error;
  });
  try {
    const queue = [...opened];
    const lane = async () => {
      for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
        const found = await checkPage(browser, origin, path, checks);
        problems.push(...found);
        options.onPage?.(path, found);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, lane));
  } finally {
    await browser.close();
    server.close();
  }
  problems.sort((a, b) =>
    a.page === b.page ? a.kind.localeCompare(b.kind) : a.page.localeCompare(b.page),
  );
  return { ok: problems.length === 0, pages, problems };
}
