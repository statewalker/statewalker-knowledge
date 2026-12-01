// The prototype's demo project (test/fixtures/demo-repo): live cells, a workspace package, a site
// component, data files and a loader, snippets, repository files, navigation and redirects.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const DEMO_DIR = fileURLToPath(new URL("./fixtures/demo-repo", import.meta.url));

function walk(dir: string, out: Record<string, string>) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out[relative(DEMO_DIR, path)] = readFileSync(path, "utf8");
  }
  return out;
}

/** The demo project as `path -> text`, with `changes` applied (`undefined` removes a file). */
export function demoFiles(
  changes: Record<string, string | undefined> = {},
): Record<string, string> {
  const files = walk(DEMO_DIR, {});
  for (const [path, text] of Object.entries(changes)) {
    if (text === undefined) delete files[path];
    else files[path] = text;
  }
  return files;
}
