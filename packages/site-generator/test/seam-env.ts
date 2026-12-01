// What the Seam 1 suite needs from its host, in Node: the theme package and the package store
// as folders, esbuild-wasm, and TypeDoc run over the project's files copied to disk.
// test-browser/runner/ swaps this module for seam-env.browser.ts when the same suite runs in
// Chromium; the suite itself imports nothing from Node.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runTypedoc } from "@statewalker/site-api-reference/typedoc";
import type { Esbuild } from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import * as esbuild from "esbuild-wasm";
import type { TypedocRunner } from "../src/core/api.ts";

export interface SeamEnv {
  /** Where the suite runs: "node" or "chromium". */
  platform: string;
  theme: FilesApi;
  cache: FilesApi;
  esbuild: Esbuild;
  /** The host's TypeDoc runner over a project given as `path -> text`. */
  typedoc(files: Record<string, string>): TypedocRunner;
}

const require = createRequire(import.meta.url);
const cacheDir = fileURLToPath(
  new URL("../node_modules/.cache/site-generator-packages", import.meta.url),
);
mkdirSync(cacheDir, { recursive: true });

export const seamEnv: SeamEnv = {
  platform: "node",
  theme: new NodeFilesApi({
    rootDir: dirname(require.resolve("@statewalker/site-theme/package.json")),
  }),
  cache: new NodeFilesApi({ rootDir: cacheDir }),
  esbuild,
  typedoc: (files) => (packageDir) => typedocOnDisk(files, packageDir),
};

/** Runs TypeDoc over `files` written to a temporary folder (removed afterwards). */
export async function typedocOnDisk(files: Record<string, string>, packageDir: string) {
  const root = mkdtempSync(join(tmpdir(), "site-api-"));
  try {
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      writeFileSync(join(root, rel), text);
    }
    return await runTypedoc(join(root, packageDir));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
