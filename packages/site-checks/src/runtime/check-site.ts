// The runtime checks: a built site (with its `build.json`) served with its `_headers` and opened in
// Chromium, every page in light mode, dark mode and at phone width.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import type { Problem } from "../static/check-source.ts";
import { type OpenedPage, openSiteSession, type SessionOptions } from "./session.ts";

export interface BuiltPage {
  slug: string;
  title: string;
  source?: string;
  cells: { id: number; mode: string; inputs: string[]; outputs: string[]; error?: string }[];
}

/** One check on one page: what was checked and, when it failed, why. */
export interface CheckResult {
  /** The page's URL path (`/guide/data/`), or the site file's (`/sitemap.xml`). */
  page: string;
  check: string;
  ok: boolean;
  cause?: string;
}

export interface RuntimeReport {
  checks: CheckResult[];
  /** The failed checks, as problems naming the page and the cause. */
  problems: Problem[];
}

export interface CheckSiteOptions extends Omit<SessionOptions, "dir"> {
  /** The built site: the folder that holds `build.json`. */
  dir: string;
  /** Only these slugs (default: every page of `build.json`). */
  pages?: string[];
  /** Phone viewport width. Default 390. */
  phoneWidth?: number;
  /** Called for each result as it is known. */
  onResult?: (result: CheckResult) => void;
}

const pathOf = (slug: string) => `/${slug}${slug ? "/" : ""}`;
const list = (items: string[]) => items.join(" | ");

export function readBuild(dir: string): { pages: BuiltPage[] } {
  const file = join(dir, "build.json");
  if (!existsSync(file)) throw new Error(`${dir} has no build.json: is it a built site?`);
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Runs every runtime check and returns the results. */
export async function checkBuiltSite(opts: CheckSiteOptions): Promise<RuntimeReport> {
  const build = readBuild(opts.dir);
  const checks: CheckResult[] = [];
  const record = (page: string, check: string, ok: boolean, cause?: string) => {
    const r: CheckResult = ok ? { page, check, ok } : { page, check, ok, cause };
    checks.push(r);
    opts.onResult?.(r);
  };
  const session = await openSiteSession(opts);
  try {
    const pages = build.pages.filter((p) => !opts.pages || opts.pages.includes(p.slug));
    for (const p of pages) {
      const path = pathOf(p.slug);
      const at = (check: string, ok: boolean, cause?: string) => record(path, check, ok, cause);

      // Light mode: the page loads and runs.
      const light = await session.open(p.slug);
      const background = await bodyBackground(light.page);
      await loadChecks(light, p, at);
      await headChecks(light, p, at);
      await renderChecks(light, at);
      await statisticsCheck(light, at);
      await inputChecks(light, p, at);
      await reactChecks(light, at);
      await statisticsEventChecks(light, at);
      const violations = await light.violations();
      at("the CSP holds", violations.length === 0, list(violations));
      await light.close();

      // Dark mode: the page still runs, and the colours change.
      const dark = await session.open(p.slug, { colorScheme: "dark" });
      const failed = await failedCells(dark.page);
      at(
        "runs in dark mode",
        dark.errors.length === 0 && failed.length === 0,
        list([...dark.errors, ...failed]),
      );
      const darkBackground = await bodyBackground(dark.page);
      at(
        "dark mode changes the page colours",
        darkBackground !== background,
        `background stays ${background}`,
      );
      await dark.close();

      // Phone width: no horizontal page scroll.
      const width = opts.phoneWidth ?? 390;
      const phone = await session.open(p.slug, { viewport: { width, height: 844 } });
      const overflow = await phone.page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      at(`no horizontal scroll at ${width} px`, overflow <= 0, `overflows by ${overflow} px`);
      await phone.close();
    }
    siteFileChecks(opts.dir, build.pages, record);
  } finally {
    await session.close();
  }
  return {
    checks,
    problems: checks
      .filter((c) => !c.ok)
      .map((c) => ({ page: c.page, message: `${c.check}: ${c.cause ?? "failed"}` })),
  };
}

type At = (check: string, ok: boolean, cause?: string) => void;

const failedCells = (page: Page) =>
  page.locator("main .observablehq--error, main .cell-error").allTextContents();

const bodyBackground = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

async function loadChecks(o: OpenedPage, p: BuiltPage, at: At) {
  at("loads", o.status === 200, `HTTP ${o.status}`);
  const failed = await failedCells(o.page);
  at("no failed cells", failed.length === 0, list(failed));
  at("no page or console errors", o.errors.length === 0, list(o.errors));
  at("nothing fetched off-origin", o.offOrigin.length === 0, o.offOrigin.join(", "));
  const roots = await o.page.locator("main .cell").count();
  at(
    "one root per live cell",
    roots === p.cells.length,
    `${p.cells.length} live cells in build.json, ${roots} roots on the page`,
  );
}

async function headChecks(o: OpenedPage, p: BuiltPage, at: At) {
  const title = await o.page.title();
  // The home page's title is the site's; every other page's starts with its own.
  const ok = title.trim() !== "" && (p.slug === "" || title.startsWith(p.title));
  at("title", ok, `"${title}" for a page titled "${p.title}"`);
  const canonical = await o.page
    .locator('link[rel="canonical"]')
    .evaluateAll((links) => links.map((l) => l.getAttribute("href") ?? ""));
  const [only] = canonical;
  const canonicalOk =
    canonical.length === 0 ||
    (canonical.length === 1 &&
      only !== undefined &&
      URL.canParse(only) &&
      new URL(only).pathname === o.path);
  at("canonical link names the page", canonicalOk, canonical.join(", ") || "none");
}

async function renderChecks(o: OpenedPage, at: At) {
  const charts = await o.page.locator("main .cell svg").evaluateAll((svgs) =>
    svgs
      .filter((s) => !s.parentElement?.closest("svg"))
      .map((s) => {
        const r = s.getBoundingClientRect();
        return { w: r.width, h: r.height };
      }),
  );
  const empty = charts.filter((c) => c.w === 0 || c.h === 0).length;
  at("charts render", empty === 0, `${empty} of ${charts.length} charts have no size`);
  const tables = await o.page
    .locator("main .cell table")
    .evaluateAll((ts) => ts.map((t) => t.querySelectorAll("tbody tr").length));
  const bare = tables.filter((rows) => rows === 0).length;
  at("tables render rows", bare === 0, `${bare} of ${tables.length} tables have no rows`);
}

/** A statistics script on the page is requested (the host is stubbed, nothing leaves). */
async function statisticsCheck(o: OpenedPage, at: At) {
  const scripts = await o.page
    .locator("script[src]")
    .evaluateAll((s) => s.map((e) => (e as HTMLScriptElement).src));
  const stats = scripts.filter((src) => o.isStatistics(src));
  if (!stats.length) return;
  const missing = stats.filter((src) => !o.statistics.includes(src));
  at("statistics script loads", missing.length === 0, `not requested: ${missing.join(", ")}`);
}

/**
 * The interactions the theme records, in the order an element is classified (a demo's link to
 * GitHub is a demo launch): the event each sends and the elements of its kind. Link kinds count
 * only links off the site's origin.
 */
const TRACKED: { event: string; selector: string; link?: boolean }[] = [
  { event: "demo-launch", selector: "[data-demo]" },
  { event: "snippet-copy", selector: "[data-snippet-copy]" },
  { event: "npm-click", selector: 'a[href*="npmjs.com/package/"]', link: true },
  { event: "github-click", selector: 'a[href^="https://github.com/"]', link: true },
  { event: "outbound-link", selector: 'a[href^="http://"], a[href^="https://"]', link: true },
];

/**
 * With a statistics script on the page: clicking the first `data-umami-event` element and the
 * first element of each tracked kind (links kept from navigating) sends exactly one event of its
 * name to the (stubbed) statistics host.
 */
async function statisticsEventChecks(o: OpenedPage, at: At) {
  const scripts = await o.page
    .locator("script[src]")
    .evaluateAll((s) => s.map((e) => (e as HTMLScriptElement).src));
  if (!scripts.some((src) => o.isStatistics(src))) return;
  const targets = await o.page.evaluate((tracked) => {
    const all = [...document.querySelectorAll("*")];
    const found: { event: string; index: number }[] = [];
    const umami = document.querySelector("[data-umami-event]");
    if (umami)
      found.push({
        event: umami.getAttribute("data-umami-event") ?? "",
        index: all.indexOf(umami),
      });
    const kindOf = (el: Element) =>
      tracked.find(
        (t) =>
          el.closest(t.selector) &&
          (!t.link ||
            new URL(el.closest("a")?.getAttribute("href") ?? "", location.href).origin !==
              location.origin),
      )?.event;
    for (const { event, selector } of tracked) {
      const el = [...document.querySelectorAll(selector)].find(
        (e) => !e.closest("[data-umami-event]") && kindOf(e) === event,
      );
      if (el) found.push({ event, index: all.indexOf(el) });
    }
    // Links stay on the page: the click is counted, the navigation dropped.
    addEventListener("click", (e) => {
      if (e.target instanceof Element && e.target.closest("a[href]")) e.preventDefault();
    });
    return found;
  }, TRACKED);
  for (const { event, index } of targets) {
    const before = o.events.length;
    await o.page.evaluate((i) => (document.querySelectorAll("*")[i] as HTMLElement).click(), index);
    await o.page.waitForTimeout(300);
    const sent = o.events.slice(before).filter((e) => e.name !== undefined);
    at(
      `statistics event "${event}" fires once`,
      sent.length === 1 && sent[0]?.name === event,
      `sent ${sent.map((e) => e.name).join(", ") || "nothing"}`,
    );
  }
}

/** Inputs whose cell feeds others: changing each one changes what a dependent cell shows. */
async function inputChecks(o: OpenedPage, p: BuiltPage, at: At) {
  const used = new Set(p.cells.flatMap((c) => c.inputs));
  const feeding = p.cells.filter((c) => c.outputs.some((name) => used.has(name)));
  for (const cell of feeding) {
    const root = o.page.locator(`#cell-${cell.id}`);
    const input = root.locator("input, select, textarea").first();
    if (!(await input.count())) continue;
    const dependents = dependentsOf(p, cell);
    const snapshot = () =>
      Promise.all(dependents.map((c) => o.page.locator(`#cell-${c.id}`).innerText()));
    const before = await snapshot();
    const errorsBefore = o.errors.length;
    const how = await changeInput(input);
    await o.page.waitForTimeout(400);
    const after = await snapshot();
    const changed = after.some((t, i) => t !== before[i]);
    at(
      `input in cell ${cell.id} drives its dependent cells`,
      changed && o.errors.length === errorsBefore,
      changed
        ? list(o.errors.slice(errorsBefore))
        : `${how}: cells ${dependents.map((c) => c.id).join(", ")} did not change`,
    );
  }
}

/** Every cell that reads `cell`'s outputs, directly or through other cells. */
function dependentsOf(p: BuiltPage, cell: BuiltPage["cells"][number]): BuiltPage["cells"] {
  const names = new Set(cell.outputs);
  const found = new Set<number>([cell.id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of p.cells) {
      if (found.has(c.id) || !c.inputs.some((n) => names.has(n))) continue;
      found.add(c.id);
      for (const n of c.outputs) names.add(n);
      grew = true;
    }
  }
  return p.cells.filter((c) => c.id !== cell.id && found.has(c.id));
}

async function changeInput(input: import("playwright").Locator): Promise<string> {
  const info = await input.evaluate((el) => {
    const e = el as HTMLInputElement;
    return {
      tag: e.tagName.toLowerCase(),
      type: e.type,
      value: e.value,
      min: e.min,
      max: e.max,
      step: e.step,
      checked: e.checked,
      name: e.name,
    };
  });
  if (info.tag === "select") {
    const values = await input
      .locator("option")
      .evaluateAll((os) => os.map((op) => (op as HTMLOptionElement).value));
    const next = values.find((v) => v !== info.value) ?? info.value;
    await input.selectOption(next);
    return `selected "${next}"`;
  }
  if (info.type === "radio") {
    const form = input.locator("xpath=ancestor::form[1]");
    const radios = (await form.count()) ? form.locator("input[type=radio]") : input;
    const n = await radios.count();
    for (let i = 0; i < n; i++) {
      const r = radios.nth(i);
      if (!(await r.isChecked())) {
        await r.check();
        return `checked radio "${await r.getAttribute("value")}"`;
      }
    }
    return "no other radio to check";
  }
  if (info.type === "checkbox") {
    await input.click();
    return "toggled the checkbox";
  }
  if (info.type === "range" || info.type === "number") {
    const max = info.max === "" ? Number(info.value) + 1 : Number(info.max);
    const min = info.min === "" ? Number(info.value) - 1 : Number(info.min);
    const next = String(Number(info.value) === max ? min : max);
    await input.fill(next);
    await input.dispatchEvent("input");
    return `set ${info.type} to ${next}`;
  }
  const next = `${info.value}x`;
  await input.fill(next);
  await input.dispatchEvent("input");
  return `typed "${next}"`;
}

/** React cells (`jsx`, `tsx`) keep and update their own state: a click changes what they show. */
async function reactChecks(o: OpenedPage, at: At) {
  const roots = o.page.locator('main .cell[data-mode="jsx"], main .cell[data-mode="tsx"]');
  const n = await roots.count();
  for (let i = 0; i < n; i++) {
    const root = roots.nth(i);
    const button = root.getByRole("button").first();
    if (!(await button.count())) continue;
    const id = await root.getAttribute("id");
    const before = await root.innerText();
    const errorsBefore = o.errors.length;
    await button.click();
    await o.page.waitForTimeout(200);
    const after = await root.innerText();
    at(
      `React state updates on click in ${id}`,
      after !== before && o.errors.length === errorsBefore,
      after === before
        ? "the cell shows the same after a click"
        : list(o.errors.slice(errorsBefore)),
    );
  }
}

/** The generated files the site carries, when it carries them; each result names its file. */
function siteFileChecks(
  dir: string,
  pages: BuiltPage[],
  record: (page: string, check: string, ok: boolean, cause?: string) => void,
) {
  const read = (name: string) => {
    const path = join(dir, name);
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
  };
  const sitemap = read("sitemap.xml");
  if (sitemap !== undefined) {
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => {
      const loc = (m[1] ?? "").trim();
      return URL.canParse(loc) ? new URL(loc).pathname : loc;
    });
    const missing = pages.map((p) => pathOf(p.slug)).filter((path) => !locs.includes(path));
    record(
      "/sitemap.xml",
      "lists every page",
      missing.length === 0,
      `missing ${missing.join(", ")}`,
    );
  }
  const robots = read("robots.txt");
  if (robots !== undefined && sitemap !== undefined) {
    record(
      "/robots.txt",
      "points at the sitemap",
      /^Sitemap:\s*\S+/m.test(robots),
      "no Sitemap: line",
    );
  }
  const redirects = read("_redirects");
  if (redirects !== undefined) {
    const bad = redirects
      .split(/\r?\n/)
      .filter((l) => l.trim() && !l.trim().startsWith("#"))
      .filter((l) => l.trim().split(/\s+/).length < 2);
    record("/_redirects", "every line names a source and a target", bad.length === 0, list(bad));
  }
}
