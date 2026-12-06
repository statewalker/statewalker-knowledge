import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { answerFor, hostRules } from "../src/check/host.ts";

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

describe("what the host answers, redirects before files (statewalker/statewalker-knowledge#95)", () => {
  const dir = mkdtempSync(join(tmpdir(), "site-astro-answer-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "_redirects"),
    "/app/* https://app.example.com/:splat 301\n/shell/* /index.html 200\n",
  );
  const rules = hostRules(dir);
  const files: Record<string, string> = {
    "/app/sw.js": "app/sw.js",
    "/index.html": "index.html",
    "/other.js": "other.js",
  };
  const fileAt = (path: string) => files[path];

  it("redirects a path a rule covers even when a built file answers it", () => {
    expect(answerFor(rules, "/app/sw.js", fileAt)).toEqual({
      kind: "redirect",
      status: 301,
      to: "https://app.example.com/sw.js",
    });
  });

  it("serves a file no rule covers", () => {
    expect(answerFor(rules, "/other.js", fileAt)).toEqual({ kind: "file", file: "other.js" });
    expect(answerFor(rules, "/missing.js", fileAt)).toEqual({ kind: "not-found" });
  });

  it("serves a 200 rule's target as if it had been asked for", () => {
    expect(answerFor(rules, "/shell/a/b", fileAt)).toEqual({ kind: "file", file: "index.html" });
  });
});
