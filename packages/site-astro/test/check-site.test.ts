import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CheckError, checkSite, defaultConcurrency } from "../src/check/index.ts";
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

  it("refuses a concurrency that is not a positive whole number", async () => {
    for (const concurrency of [0, -2, 1.5, Number.NaN])
      await expect(
        checkSite({ siteDir: join(fixtures, "checked"), build: false, concurrency }),
      ).rejects.toThrow(new CheckError("--concurrency must be a positive whole number"));
  });
});

describe("defaultConcurrency", () => {
  // Pages mostly wait on their cells and the browser, so two per core keep the cores busy:
  // cellb.dev's 395 pages took 238 s with 4 lanes and 182 s with 8 on 4 cores, no faster with 12 or 16.
  it("opens two pages per core, at least four", () => {
    expect(defaultConcurrency(4)).toBe(8);
    expect(defaultConcurrency(1)).toBe(4);
    expect(defaultConcurrency(16)).toBe(32);
  });
});
