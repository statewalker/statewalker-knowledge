// The core is isomorphic (ADR 2026-11-30-isomorphic-site-generator): the Seam 1 suite that
// `pnpm test` runs in Node runs again inside a Chromium tab, and the browser host builds the demo
// project in a tab into the same bytes as a Node build, apart from build metadata.
//
// Chromium in the test container does not see the session's HTTPS proxy, so the tab's requests
// to registry.npmjs.org are answered from Node (fetching the same URL, adding the CORS header the
// real registry sends). On a machine with direct access the route only relays.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generate } from "../src/index.ts";
import { demoFiles } from "../test/demo-fixture.ts";
import { fixtureFiles } from "../test/fixture.ts";
import { readBytes, toBase64 } from "../test/read.ts";
import { seamEnv, typedocOnDisk } from "../test/seam-env.ts";
import { bundleSeam1, SEAM1_FILES } from "./runner/bundle.ts";
import type { Seam1Page } from "./runner/entry.ts";
import type { TestResult } from "./runner/vitest-shim.ts";

const require = createRequire(import.meta.url);
const packageDir = fileURLToPath(new URL("..", import.meta.url));
const themeDir = dirname(require.resolve("@statewalker/site-theme/package.json"));
const wasm = readFileSync(
  join(dirname(require.resolve("esbuild-wasm/package.json")), "esbuild.wasm"),
);

/** The theme package as the tab gets it: package.json and src/, as `path -> base64`. */
function themeFiles(): Record<string, string> {
  const map: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path);
      else map[relative(themeDir, path)] = readFileSync(path).toString("base64");
    }
  };
  map["package.json"] = readFileSync(join(themeDir, "package.json")).toString("base64");
  walk(join(themeDir, "src"));
  return map;
}

/** The Seam 1 tests as vitest collects them in Node (`vitest list`), as `file: describe > test`. */
function nodeTestNames(): string[] {
  const dir = mkdtempSync(join(tmpdir(), "seam1-list-"));
  try {
    execFileSync(
      process.execPath,
      [
        join(dirname(require.resolve("vitest/package.json")), "vitest.mjs"),
        "list",
        `--json=${join(dir, "list.json")}`,
        ...SEAM1_FILES.map((f) => `test/${f}`),
      ],
      { cwd: packageDir, stdio: "ignore" },
    );
    const list = JSON.parse(readFileSync(join(dir, "list.json"), "utf8")) as {
      name: string;
      file: string;
    }[];
    return list.map((t) => `${basename(t.file)}: ${t.name}`).sort();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

let server: Server;
let browser: Browser;
let page: Page;
let origin: string;
let nodeImports: string[] = [];
let registryRequests = 0;

beforeAll(async () => {
  const bundle = await bundleSeam1();
  nodeImports = bundle.nodeImports;
  server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === "/seam1.js")
      return res.writeHead(200, { "Content-Type": "text/javascript" }).end(bundle.code);
    if (path === "/esbuild.wasm")
      return res.writeHead(200, { "Content-Type": "application/wasm" }).end(wasm);
    res
      .writeHead(200, { "Content-Type": "text/html" })
      .end(`<!doctype html><title>seam 1</title><script type="module" src="/seam1.js"></script>`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  browser = await chromium.launch();
  page = await browser.newPage();
  await page.route("https://registry.npmjs.org/**", async (route) => {
    registryRequests++;
    const r = await fetch(route.request().url());
    await route.fulfill({
      status: r.status,
      body: Buffer.from(await r.arrayBuffer()),
      headers: {
        "content-type": r.headers.get("content-type") ?? "application/octet-stream",
        "access-control-allow-origin": "*",
      },
    });
  });
  await page.exposeFunction("siteTypedoc", typedocOnDisk);
  page.on("pageerror", (e) => console.error("pageerror:", e.message));
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => "seam1" in globalThis);
}, 300_000);

afterAll(async () => {
  await browser?.close();
  server?.close();
});

const inTab = <K extends keyof Seam1Page>(name: K, input: Parameters<Seam1Page[K]>[0]) =>
  page.evaluate(
    ([n, i]) =>
      (globalThis as unknown as { seam1: Record<string, (i: unknown) => unknown> }).seam1[n]!(i),
    [name, input] as const,
  ) as Promise<Awaited<ReturnType<Seam1Page[K]>>>;

it("bundles the suite and the browser host with no node:* import", () => {
  expect(nodeImports).toEqual([]);
});

describe("the Seam 1 suite in Chromium", () => {
  let results: TestResult[];
  beforeAll(async () => {
    results = await inTab("runSeam1", { wasmURL: `${origin}/esbuild.wasm`, theme: themeFiles() });
  }, 1_200_000);

  it("runs the tests vitest runs in Node, file by file", () => {
    const inNode = nodeTestNames();
    expect(inNode.length).toBeGreaterThan(30);
    expect(results.map((r) => `${r.file}: ${r.name}`).sort()).toEqual(inNode);
  });

  it("passes every test", () => {
    const failed = results.filter((r) => r.error).map((r) => `${r.file}: ${r.name}\n${r.error}`);
    expect(failed).toEqual([]);
  });

  it("fetched the npm packages through the tab's fetch", () => {
    expect(registryRequests).toBeGreaterThan(0);
  });
});

/**
 * A file without its build metadata: build.json's time and package counts, and what the demo's
 * `build-stats.json` loader records about its run (when, and in which runtime).
 */
function withoutMetadata(path: string, bytes: Uint8Array): string {
  const json = () => JSON.parse(new TextDecoder().decode(bytes));
  if (path === "/build.json") {
    const { builtAt: _t, packages: _p, ...rest } = json();
    return JSON.stringify(rest);
  }
  if (path === "/data/build-stats.json") {
    const { generatedAt: _t, runtime: _r, ...rest } = json();
    return JSON.stringify(rest);
  }
  return toBase64(bytes);
}

it("builds the demo project in a tab into the bytes of the Node build", async () => {
  const project = demoFiles();
  const nodeOut = new MemFilesApi();
  const node = await generate({
    source: await fixtureFiles(project),
    out: nodeOut,
    theme: seamEnv.theme,
    cache: seamEnv.cache,
    esbuild: seamEnv.esbuild,
  });
  expect(node.problems).toEqual([]);
  const nodeFiles: Record<string, string> = {};
  for await (const e of nodeOut.list("/", { recursive: true })) {
    if (e.kind === "file")
      nodeFiles[e.path] = withoutMetadata(e.path, await readBytes(nodeOut, e.path));
  }

  const encoded = Object.fromEntries(
    Object.entries(project).map(([p, t]) => [p, Buffer.from(t).toString("base64")]),
  );
  const tab = await inTab("buildInTab", {
    wasmURL: `${origin}/esbuild.wasm`,
    theme: themeFiles(),
    project: encoded,
  });
  expect(tab.problems).toEqual([]);
  const tabFiles = Object.fromEntries(
    Object.entries(tab.files).map(([p, b64]) => [
      p,
      withoutMetadata(p, Uint8Array.from(Buffer.from(b64, "base64"))),
    ]),
  );
  expect(Object.keys(tabFiles).sort()).toEqual(Object.keys(nodeFiles).sort());
  const differing = Object.keys(nodeFiles).filter((p) => tabFiles[p] !== nodeFiles[p]);
  expect(differing).toEqual([]);
  expect(Object.keys(nodeFiles).length).toBeGreaterThan(10);
}, 600_000);
