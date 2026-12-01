// Seam 2 (one check): the site the Node `build` CLI writes opens in Chromium with the cell's
// output shown and no console error. Set SITE_SCREENSHOT=<file.png> to keep a screenshot.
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
  server = createServer((req, res) => {
    let path = join(out, decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname));
    try {
      if (statSync(path).isDirectory()) path = join(path, "index.html");
      const body = readFileSync(path);
      res.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream" });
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
