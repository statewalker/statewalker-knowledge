/**
 * Browser host of the site generator: the same core as the Node CLI, in a tab, for previews.
 * esbuild-wasm runs in the page (initialized once from `wasmURL`), npm packages come from the
 * registry through the tab's `fetch`, and every FilesApi is the caller's choice: memory by default,
 * or a folder of the origin private file system (`opfsFolder`), which keeps the package store
 * between visits.
 *
 * The tab cannot read a repository from disk or run TypeDoc: the page that calls
 * `generateInBrowser` passes the project as a FilesApi (files a host fetched, a commit read
 * through a CORS proxy) and, for API reference pages, a `typedoc` runner of its own.
 */
import type { Esbuild } from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { getOPFSFilesApi } from "@statewalker/webrun-files-browser";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import * as esbuild from "esbuild-wasm";
import { type GenerateOptions, type GenerateResult, generate } from "../core/generate.ts";

export interface BrowserGenerateOptions extends Omit<GenerateOptions, "esbuild" | "out" | "cache"> {
  /** Where the page serves `esbuild-wasm/esbuild.wasm` (the version of the bundled esbuild-wasm). */
  wasmURL: string | URL;
  /** Where the site is written. Default: a new in-memory FilesApi. */
  out?: FilesApi;
  /** The package store. Default: a new in-memory one (every build fetches its packages). */
  cache?: FilesApi;
}

export interface BrowserGenerateResult extends GenerateResult {
  /** The site the build wrote. */
  out: FilesApi;
}

let initialized: Promise<Esbuild> | undefined;

/** esbuild-wasm, initialized once per page (a second `initialize` would throw). */
export function initEsbuild(wasmURL: string | URL): Promise<Esbuild> {
  initialized ??= esbuild.initialize({ wasmURL }).then(() => esbuild as Esbuild);
  return initialized;
}

/** A folder of the origin private file system as a FilesApi (created when missing). */
export async function opfsFolder(path: string): Promise<FilesApi> {
  const root = await getOPFSFilesApi();
  const dir = `/${path.replace(/^\/+|\/+$/g, "")}`;
  if (dir === "/") return root;
  await root.mkdir(dir);
  return new CompositeFilesApi(root, dir);
}

/** Builds the site in the tab: `generate()` with esbuild-wasm and the tab's `fetch`. */
export async function generateInBrowser(o: BrowserGenerateOptions): Promise<BrowserGenerateResult> {
  const { wasmURL, out = new MemFilesApi(), cache = new MemFilesApi(), ...rest } = o;
  const result = await generate({
    ...rest,
    out,
    cache,
    esbuild: await initEsbuild(wasmURL),
    fetch: rest.fetch ?? globalThis.fetch.bind(globalThis),
  });
  return { ...result, out };
}
