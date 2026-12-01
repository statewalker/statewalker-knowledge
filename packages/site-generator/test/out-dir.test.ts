import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { outDirRefusal, siteOutDirRefusal } from "../src/hosts/out-dir.ts";

const project = "/work/project";
const cwd = "/work/project";

describe("outDirRefusal", () => {
  it("accepts a fresh folder inside the project", () => {
    expect(outDirRefusal("/work/project/dist", project, cwd)).toBeUndefined();
  });

  it("accepts a folder outside the project", () => {
    expect(outDirRefusal("/tmp/out", project, cwd)).toBeUndefined();
  });

  it("refuses the project itself, the current directory and their ancestors", () => {
    expect(outDirRefusal("/work/project", project, cwd)).toMatch(/project/);
    expect(outDirRefusal("/work", project, cwd)).toMatch(/project/);
    expect(outDirRefusal("/", project, cwd)).toMatch(/project/);
    expect(outDirRefusal("/home/me", project, "/home/me/src")).toMatch(/current directory/);
  });

  it("refuses the site folder and anything inside it", () => {
    expect(outDirRefusal("/work/project/site", project, cwd)).toMatch(/site/);
    expect(outDirRefusal("/work/project/site/pages", project, cwd)).toMatch(/site/);
  });

  it("refuses the project's .git directory", () => {
    expect(outDirRefusal("/work/project/.git", project, cwd)).toMatch(/\.git/);
  });

  it("does not take a sibling sharing a prefix for an ancestor or the site folder", () => {
    expect(outDirRefusal("/work/project-dist", project, cwd)).toBeUndefined();
    expect(outDirRefusal("/work/project/site-dist", project, cwd)).toBeUndefined();
  });
});

describe("siteOutDirRefusal", () => {
  const work = mkdtempSync(join(tmpdir(), "site-out-dir-"));

  it("accepts a missing folder and an empty one", () => {
    expect(siteOutDirRefusal(join(work, "missing"))).toBeUndefined();
    mkdirSync(join(work, "empty"));
    expect(siteOutDirRefusal(join(work, "empty"))).toBeUndefined();
  });

  it("accepts a folder holding an earlier build", () => {
    const dir = join(work, "built");
    mkdirSync(dir);
    writeFileSync(join(dir, "index.html"), "<html></html>");
    writeFileSync(
      join(dir, "build.json"),
      JSON.stringify({ repo: ".", builtAt: "2026-12-01T00:00:00.000Z", pages: [] }),
    );
    expect(siteOutDirRefusal(dir)).toBeUndefined();
  });

  it("refuses a folder that holds something else", () => {
    const clone = join(work, "httpeers");
    mkdirSync(join(clone, ".git"), { recursive: true });
    writeFileSync(join(clone, "README.md"), "an unrelated clone");
    expect(siteOutDirRefusal(clone)).toMatch(/no build\.json/);

    const foreign = join(work, "foreign");
    mkdirSync(foreign);
    writeFileSync(join(foreign, "build.json"), '{"name":"some other tool"}');
    expect(siteOutDirRefusal(foreign)).toMatch(/no build\.json/);

    writeFileSync(join(work, "a-file"), "x");
    expect(siteOutDirRefusal(join(work, "a-file"))).toMatch(/not a folder/);
  });
});
