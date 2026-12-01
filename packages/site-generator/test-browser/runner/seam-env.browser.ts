// What the Seam 1 suite needs from its host, in a Chromium tab: the theme's files handed over by
// the test's Node side, an in-memory package store filled from the registry through the tab's
// fetch, esbuild-wasm, and TypeDoc run by the Node side (a tab cannot run it).
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { initEsbuild } from "../../src/hosts/browser.ts";
import type { SeamEnv } from "../../test/seam-env.ts";

declare global {
  /** Exposed by the test's Node side: TypeDoc over the project's files copied to disk. */
  var siteTypedoc: (files: Record<string, string>, packageDir: string) => Promise<unknown>;
}

export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function filesFrom(map: Record<string, string>): Promise<FilesApi> {
  const files = new MemFilesApi();
  for (const [path, b64] of Object.entries(map)) await files.write(`/${path}`, [fromBase64(b64)]);
  return files;
}

// Filled by `prepare()` before the suite runs; the suite reads it only inside its hooks and tests.
export const seamEnv = {
  platform: "chromium",
  typedoc: (files) => (packageDir) => globalThis.siteTypedoc(files, packageDir),
} as SeamEnv;

export async function prepare(input: { wasmURL: string; theme: Record<string, string> }) {
  seamEnv.esbuild = await initEsbuild(input.wasmURL);
  seamEnv.theme = await filesFrom(input.theme);
  seamEnv.cache = new MemFilesApi();
}
