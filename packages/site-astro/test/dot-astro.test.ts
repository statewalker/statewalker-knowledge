import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSite, projectDir } from "../src/index.ts";
import { copyFixture } from "./support.ts";

describe("the kit's .astro folder", () => {
  it("is dropped when another site is built, so no content store leaks between sites", async () => {
    const one = copyFixture("basic");
    const two = copyFixture("basic");
    try {
      await buildSite({ siteDir: one.dir, logLevel: "error" });
      const stale = join(projectDir, ".astro", "stale-from-another-site");
      writeFileSync(stale, "x");
      await buildSite({ siteDir: one.dir, logLevel: "error" });
      expect(existsSync(stale)).toBe(true); // same site: kept
      await buildSite({ siteDir: two.dir, logLevel: "error" });
      expect(existsSync(stale)).toBe(false);
      expect(readFileSync(join(projectDir, ".astro", "site-astro-owner"), "utf8")).toContain(
        two.dir,
      );
    } finally {
      one.done();
      two.done();
    }
  });
});
