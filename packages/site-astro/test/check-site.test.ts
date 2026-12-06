import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CheckError, checkSite } from "../src/check/index.ts";
import { fixtures } from "./support.ts";

// These refusals come before any browser starts, so they run without Chromium.
describe("checkSite refuses to check nothing", () => {
  it("fails on a build folder without pages", async () => {
    const empty = mkdtempSync(join(tmpdir(), "site-astro-empty-"));
    try {
      await expect(
        checkSite({ siteDir: join(fixtures, "checked"), outDir: empty, build: false }),
      ).rejects.toThrow(new CheckError(`no pages in ${empty}`));
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it("fails on a build folder that does not exist", async () => {
    const missing = join(tmpdir(), "site-astro-no-such-folder");
    await expect(
      checkSite({ siteDir: join(fixtures, "checked"), outDir: missing, build: false }),
    ).rejects.toThrow(
      new CheckError(`no build at ${missing}: run sw-site build, or check without --no-build`),
    );
  });

  it("refuses a timeout that is not a positive number", async () => {
    await expect(
      checkSite({ siteDir: join(fixtures, "checked"), build: false, timeout: Number.NaN }),
    ).rejects.toThrow(new CheckError("--timeout must be a positive number of milliseconds"));
  });
});
