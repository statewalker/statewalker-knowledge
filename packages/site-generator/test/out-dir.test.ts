import { describe, expect, it } from "vitest";
import { outDirRefusal } from "../src/hosts/out-dir.ts";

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
