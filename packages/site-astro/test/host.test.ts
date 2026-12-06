import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { hostRules } from "../src/check/host.ts";

describe("the host's rules, as sw-site check serves a build", () => {
  const dir = mkdtempSync(join(tmpdir(), "site-astro-host-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "_headers"),
    "/*\n  X-A: all\n  X-B: all\n\n# a comment\n/docs/*\n  X-B: docs\n/docs/:page/raw\n  X-C: raw\n",
  );
  writeFileSync(
    join(dir, "_redirects"),
    "/old/ /new/ 301\n/moved/* /guides/:splat 302\n/u/:name /people/:name/\n",
  );
  const rules = hostRules(dir);

  it("applies every matching block, later blocks winning", () => {
    expect(rules.headersFor("/")).toEqual({ "x-a": "all", "x-b": "all" });
    expect(rules.headersFor("/docs/a/")).toEqual({ "x-a": "all", "x-b": "docs" });
    expect(rules.headersFor("/docs/a/raw")).toEqual({ "x-a": "all", "x-b": "docs", "x-c": "raw" });
    expect(rules.headersFor("/docs/a/b/raw")["x-c"]).toBeUndefined();
  });

  it("redirects with the status given, 301 by default, filling :splat and placeholders", () => {
    expect(rules.redirectFor("/old/")).toEqual({ to: "/new/", status: 301 });
    expect(rules.redirectFor("/moved/a/b/")).toEqual({ to: "/guides/a/b/", status: 302 });
    expect(rules.redirectFor("/u/ana")).toEqual({ to: "/people/ana/", status: 301 });
    expect(rules.redirectFor("/old")).toBeUndefined();
  });

  it("has no rules for a build without the files", () => {
    const empty = hostRules(join(dir, "missing"));
    expect(empty.headersFor("/")).toEqual({});
    expect(empty.redirectFor("/old/")).toBeUndefined();
  });
});
