// Seam 2: the site the Node `build` CLI writes, served with its own `_headers` applied, opens in
// Chromium with the cell's output shown, no console error and no CSP violation on any page.
// Set SITE_SCREENSHOT=<file.png> to keep a screenshot.
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { FIXTURE } from "../test/fixture.ts";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "../src/hosts/cli.ts");
const work = mkdtempSync(join(tmpdir(), "site-generator-"));
const project = join(work, "project");
const out = join(work, "out");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
};
let server: Server;
let origin: string;
let headerRules: { pattern: RegExp; headers: [string, string][] }[] = [];

/** `_headers` (Cloudflare/Netlify format): a path pattern, then indented `Name: value` lines. */
function parseHeaders(text: string) {
  const rules: typeof headerRules = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      const glob = line
        .trim()
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*");
      rules.push({ pattern: new RegExp(`^${glob}$`), headers: [] });
    } else {
      const at = line.indexOf(":");
      rules.at(-1)?.headers.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
    }
  }
  return rules;
}

beforeAll(async () => {
  for (const [path, text] of Object.entries(FIXTURE)) {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), text);
  }
  await promisify(execFile)(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", cli, "build", project, "--out", out],
    { cwd: here },
  );
  headerRules = parseHeaders(readFileSync(join(out, "_headers"), "utf8"));
  server = createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    let path = join(out, urlPath);
    try {
      if (statSync(path).isDirectory()) path = join(path, "index.html");
      const body = readFileSync(path);
      const headers: Record<string, string> = {
        "Content-Type": TYPES[extname(path)] ?? "application/octet-stream",
      };
      for (const rule of headerRules) {
        if (rule.pattern.test(urlPath)) for (const [k, v] of rule.headers) headers[k] = v;
      }
      res.writeHead(200, headers);
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}, 300_000);

afterAll(() => {
  server?.close();
  rmSync(work, { recursive: true, force: true });
});

it("shows the cell's output with no console error", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      deviceScaleFactor: 2,
      viewport: { width: 1100, height: 700 },
    });
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    const offOrigin: string[] = [];
    page.on("request", (r) => {
      if (!r.url().startsWith(origin)) offOrigin.push(r.url());
    });
    await page.goto(`${origin}/`);
    await expect.poll(() => page.getByTestId("answer").textContent()).toBe("The answer is 42");
    expect(await page.title()).toBe("Tracer site");
    expect(errors).toEqual([]);
    expect(offOrigin).toEqual([]);
    if (process.env.SITE_SCREENSHOT) await page.screenshot({ path: process.env.SITE_SCREENSHOT });
  } finally {
    await browser.close();
  }
});

it("holds the CSP from _headers on every page, with no violation reported", async () => {
  expect(headerRules.some((r) => r.headers.some(([k]) => k === "Content-Security-Policy"))).toBe(
    true,
  );
  const build = JSON.parse(readFileSync(join(out, "build.json"), "utf8"));
  const paths = [
    ...build.pages.map((p: { slug: string }) => `/${p.slug}${p.slug ? "/" : ""}`),
    "/tags/",
    "/tags/cells/",
    "/tags/guides/",
  ];
  const browser = await chromium.launch();
  try {
    for (const path of paths) {
      const page = await browser.newPage();
      await page.addInitScript(() => {
        const seen: string[] = [];
        (window as unknown as { __cspViolations: string[] }).__cspViolations = seen;
        document.addEventListener("securitypolicyviolation", (e) =>
          seen.push(`${e.violatedDirective} ${e.blockedURI}`),
        );
      });
      const errors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      page.on("pageerror", (e) => errors.push(e.message));
      const response = await page.goto(`${origin}${path}`, { waitUntil: "networkidle" });
      expect(response?.headers()["content-security-policy"]).toContain("default-src 'self'");
      if (path === "/") {
        await expect.poll(() => page.getByTestId("answer").textContent()).toBe("The answer is 42");
      }
      if (path === "/tags/") {
        await page.locator("input[data-tag-filter]").fill("gui");
        await expect.poll(() => page.locator('[data-tag="cells"]').isHidden()).toBe(true);
        expect(await page.locator('[data-tag="guides"]').isVisible()).toBe(true);
      }
      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      expect({ path, violations, errors }).toEqual({ path, violations: [], errors: [] });
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
