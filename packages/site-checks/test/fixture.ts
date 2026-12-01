// The prototype's fixture project (`protos/site-generator/fixtures/demo-repo`, with a declared tag
// vocabulary added), loaded into an in-memory FilesApi, with variants built by editing its files.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";

export const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures/demo-repo");

function walk(dir: string, out: Record<string, string>) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out[relative(FIXTURE_DIR, path)] = readFileSync(path, "utf8");
  }
  return out;
}

/** The fixture's files: project-relative path -> text. */
export function fixture(): Record<string, string> {
  return walk(FIXTURE_DIR, {});
}

export async function memFiles(files: Record<string, string>): Promise<FilesApi> {
  const fs = new MemFilesApi();
  const enc = new TextEncoder();
  for (const [path, text] of Object.entries(files)) await fs.write(`/${path}`, [enc.encode(text)]);
  return fs;
}

/**
 * Imports a variant's `site.config.ts` text. The file goes under this package's `node_modules`, so
 * vitest's module runner (which skips Node's resolve hooks) resolves `@statewalker/site-generator`.
 */
export async function loadConfigText(text: string): Promise<unknown> {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { loadSiteConfig } = await import("../src/node/index.ts");
  const cache = join(FIXTURE_DIR, "../../../node_modules/.cache");
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, "site-checks-config-"));
  mkdirSync(join(dir, "site"));
  writeFileSync(join(dir, "site/site.config.ts"), text);
  return loadSiteConfig(dir);
}
