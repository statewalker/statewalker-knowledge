// Browser host of the isomorphic generator: the same core, in a tab. Sources, theme, package
// store and output are in-memory FilesApi instances (OPFS works the same way); esbuild-wasm runs
// in the page. Bundled for the browser by test/browser-build.ts; a Node built-in would fail that bundle.
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import * as esbuild from "esbuild-wasm";
import { listFiles, readBytes, toBase64, writeBytes } from "../core/fs.ts";
import { generate } from "../core/generate.ts";
import { PINS } from "./pins.ts";

const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function filesFrom(map: Record<string, string>): Promise<FilesApi> {
  const files = new MemFilesApi();
  for (const [path, b64] of Object.entries(map))
    await writeBytes(files, `/${path}`, fromBase64(b64));
  return files;
}

let initialized: Promise<void> | undefined;

export async function buildInBrowser(input: {
  wasmURL: string;
  project: Record<string, string>;
  theme: Record<string, string>;
  repo?: string;
  commit?: string;
  preview?: boolean;
}) {
  initialized ??= esbuild.initialize({ wasmURL: input.wasmURL });
  await initialized;
  const out = new MemFilesApi();
  const started = performance.now();
  const logs: string[] = [];
  const result = await generate({
    source: await filesFrom(input.project),
    theme: await filesFrom(input.theme),
    out,
    cache: new MemFilesApi(),
    pins: PINS,
    esbuild,
    preview: input.preview,
    repo: input.repo,
    commit: input.commit,
    log: (m) => logs.push(m),
  });
  const files: Record<string, string> = {};
  for (const rel of await listFiles(out, "/"))
    files[rel] = toBase64(await readBytes(out, `/${rel}`));
  const mem = (performance as { memory?: { usedJSHeapSize: number } }).memory;
  return {
    ms: Math.round(performance.now() - started),
    heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : undefined,
    userAgent: navigator.userAgent,
    problems: result.problems,
    timings: result.timings,
    packages: result.packages,
    pages: result.pages.length,
    cells: result.pages.reduce((n, p) => n + p.cells.length, 0),
    logs,
    files,
  };
}

(globalThis as { buildInBrowser?: typeof buildInBrowser }).buildInBrowser = buildInBrowser;
