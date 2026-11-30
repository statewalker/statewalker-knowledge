/**
 * Runs the isomorphic generator INSIDE a Chromium tab and writes what it produced to a folder,
 * so test/verify.ts can check it like any other build.
 *
 *   node --experimental-strip-types iso/test/browser-build.ts <project-dir> <out-dir>
 *
 * 1. Bundles iso/src/hosts/browser.ts for the browser with esbuild (platform: browser): a `node:*`
 *    import anywhere in the core fails here.
 * 2. Serves it with esbuild.wasm on a local origin; the tab initializes esbuild-wasm itself.
 * 3. Hands the tab the project's and the theme's files; the tab builds the site into an in-memory
 *    FilesApi, fetching npm packages from registry.npmjs.org with its own fetch().
 *    The test container's proxy is not visible to Chromium, so the harness answers those registry
 *    requests by fetching them in Node, adding the CORS header the real registry sends.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");
const ISO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(ISO, "..");
const project = resolve(process.argv[2] ?? join(ROOT, "fixtures/demo-repo"));
const outDir = resolve(process.argv[3] ?? join(ROOT, "dist-iso-browser"));

const t0 = Date.now();
const built = await esbuild.build({
  entryPoints: [join(ISO, "src/hosts/browser.ts")],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  write: false,
  logLevel: "error",
});
const hostJs = built.outputFiles[0].contents;
console.log(
  `host bundle: ${(hostJs.length / 1e6).toFixed(2)} MB for the browser, no Node built-ins (${Date.now() - t0} ms)`,
);
const wasm = readFileSync(join(ROOT, "node_modules/esbuild-wasm/esbuild.wasm"));

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/host.js")
    return res.writeHead(200, { "Content-Type": "text/javascript" }).end(hostJs);
  if (url.pathname === "/esbuild.wasm")
    return res.writeHead(200, { "Content-Type": "application/wasm" }).end(wasm);
  res
    .writeHead(200, { "Content-Type": "text/html" })
    .end(`<!doctype html><title>build</title><script type="module" src="/host.js"></script>`);
});
await new Promise<void>((r) => server.listen(0, r));
const origin = `http://localhost:${(server.address() as { port: number }).port}`;

const read = (dir: string) => {
  const map: Record<string, string> = {};
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (n === "node_modules" || n.startsWith(".")) continue;
      if (statSync(p).isDirectory()) walk(p);
      else map[relative(dir, p)] = readFileSync(p).toString("base64");
    }
  };
  walk(dir);
  return map;
};

const browser = await chromium.launch();
const page = await browser.newPage();
let registryRequests = 0;
await page.route("https://registry.npmjs.org/**", async (route) => {
  registryRequests++;
  const r = await fetch(route.request().url());
  const body = Buffer.from(await r.arrayBuffer());
  await route.fulfill({
    status: r.status,
    body,
    headers: {
      "content-type": r.headers.get("content-type") ?? "application/octet-stream",
      "access-control-allow-origin": "*",
    },
  });
});
page.on("pageerror", (e) => console.error("pageerror:", e.message));
await page.goto(origin);
await page.waitForFunction(() => "buildInBrowser" in globalThis);
const result = await page.evaluate(
  (input) =>
    (
      globalThis as unknown as { buildInBrowser: (i: unknown) => Promise<Record<string, unknown>> }
    ).buildInBrowser(input),
  {
    wasmURL: `${origin}/esbuild.wasm`,
    project: read(project),
    theme: read(join(ISO, "theme")),
    repo: "in-browser",
  },
);
await browser.close();
server.close();

const files = result.files as Record<string, string>;
rmSync(outDir, { recursive: true, force: true });
for (const [rel, b64] of Object.entries(files)) {
  mkdirSync(dirname(join(outDir, rel)), { recursive: true });
  writeFileSync(join(outDir, rel), Buffer.from(b64, "base64"));
}
const problems = result.problems as { page: string; message: string }[];
for (const p of problems) console.error(`✗ ${p.page}: ${p.message}`);
console.log(
  `${problems.length ? "✗" : "✓"} built in the tab (${result.userAgent}): ${result.pages} pages, ${result.cells} live cells, ` +
    `${Object.keys(files).length} files, ${result.ms} ms, heap ${result.heapMB} MB, ${registryRequests} registry requests ` +
    `${JSON.stringify(result.timings)} → ${outDir}`,
);
process.exit(problems.length ? 1 : 0);
