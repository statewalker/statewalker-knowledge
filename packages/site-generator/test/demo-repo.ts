// The prototype's demo project (test/fixtures/demo-repo) as `path -> text`, read from disk.
// In Chromium, test-browser/runner/ replaces this module with the same files embedded.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const DEMO_DIR = fileURLToPath(new URL("./fixtures/demo-repo", import.meta.url));

export function readTree(dir: string, out: Record<string, string> = {}, root = dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) readTree(path, out, root);
    else out[relative(root, path)] = readFileSync(path, "utf8");
  }
  return out;
}

export const DEMO_REPO: Record<string, string> = readTree(DEMO_DIR);
