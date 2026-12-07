import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { freshCache, renderFingerprint } from "../src/cache.ts";

describe("the rendering cache", () => {
  const dirs: string[] = [];
  const temp = () => {
    const dir = mkdtempSync(join(tmpdir(), "sw-cache-"));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("is fingerprinted by the kit's version and every file of the design's folder", () => {
    const design = temp();
    writeFileSync(join(design, "index.ts"), "export default {};\n");
    mkdirSync(join(design, "components"));
    writeFileSync(join(design, "components", "Footer.astro"), "<footer />\n");
    const first = renderFingerprint("0.3.0", join(design, "index.ts"));
    expect(renderFingerprint("0.3.0", join(design, "index.ts"))).toBe(first);
    expect(renderFingerprint("0.3.1", join(design, "index.ts"))).not.toBe(first);
    writeFileSync(join(design, "components", "Footer.astro"), "<footer>changed</footer>\n");
    expect(renderFingerprint("0.3.0", join(design, "index.ts"))).not.toBe(first);
    // Installed packages are not the design's.
    const now = renderFingerprint("0.3.0", join(design, "index.ts"));
    mkdirSync(join(design, "node_modules"));
    writeFileSync(join(design, "node_modules", "x.js"), "x");
    expect(renderFingerprint("0.3.0", join(design, "index.ts"))).toBe(now);
  });

  it("is emptied when the fingerprint changes, and kept while it does not", () => {
    const cache = join(temp(), "astro-x");
    expect(freshCache(cache, "a")).toBe(false);
    writeFileSync(join(cache, "data-store.json"), "{}");
    expect(freshCache(cache, "a")).toBe(false);
    expect(existsSync(join(cache, "data-store.json"))).toBe(true);
    expect(freshCache(cache, "b")).toBe(true);
    expect(existsSync(join(cache, "data-store.json"))).toBe(false);
  });
});
