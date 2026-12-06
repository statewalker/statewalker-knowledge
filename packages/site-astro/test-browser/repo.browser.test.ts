import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkSite } from "../src/check/index.ts";
import { fixtures } from "../test/support.ts";

// Inside the package, so the site's generators resolve `@statewalker/site-astro` to the kit.
const sites = new URL("../.test-sites/", import.meta.url).pathname;

it("checks clean: repository pages, generated pages whose cells import the generated data, API pages", async () => {
  mkdirSync(sites, { recursive: true });
  const root = mkdtempSync(sites);
  try {
    cpSync(join(fixtures, "repo"), join(root, "repo"), { recursive: true });
    const report = await checkSite({ siteDir: join(root, "repo", "site"), logLevel: "error" });
    expect(report.problems).toEqual([]);
    expect(report.pages).toEqual(
      expect.arrayContaining(["/", "/docs/guide/", "/examples/one/", "/api/shapes/area/"]),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 240_000);
