// The rendering cache (Astro's `cacheDir`) holds rendered Markdown with the design's code theme and
// the kit's plugins in it: a stylesheet name Expressive Code derived from the design, the table
// labels. It is cleared when what rendered it changed (the design's files, the kit's version), or
// a build after such a change serves pages that link to stylesheets the build no longer writes.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** Every file under `dir` (node_modules and dot folders left out), its path and bytes hashed. */
function hashTree(hash: ReturnType<typeof createHash>, dir: string, rel = "") {
  for (const entry of readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) hashTree(hash, dir, path);
    else if (entry.isFile()) hash.update(`${path}\0`).update(readFileSync(join(dir, path)));
  }
}

/**
 * What rendered a cache: the kit's version and, for a design of the site's own, every file of the
 * design's folder (a single-file design: its file).
 */
export function renderFingerprint(kitVersion: string, designFile?: string): string {
  const hash = createHash("sha256").update(`kit ${kitVersion}\0`);
  if (designFile) {
    // A folder design (`<dir>/index.ts`): all its files; a module file: itself.
    if (/^index\.[cm]?[jt]s$/.test(basename(designFile))) hashTree(hash, dirname(designFile));
    else hash.update(readFileSync(designFile));
  }
  return hash.digest("hex");
}

/** Empties `cacheDir` when its fingerprint is not `fingerprint`, then records it. */
export function freshCache(cacheDir: string, fingerprint: string): boolean {
  const file = join(cacheDir, "render-fingerprint");
  const current = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  if (current === fingerprint) return false;
  rmSync(cacheDir, { recursive: true, force: true });
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(file, fingerprint);
  return current !== undefined;
}
