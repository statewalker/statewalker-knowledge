// What `sw-site build` writes for agents: /llms.txt and /llms-full.txt (llmstxt.org).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSite } from "../src/index.ts";
import { copyFixture, read } from "./support.ts";

describe("a build's llms.txt and llms-full.txt", () => {
  let site: ReturnType<typeof copyFixture>;
  let out: string;
  beforeAll(async () => {
    site = copyFixture("basic");
    const more = join(site.dir, "content/guides/more.md");
    writeFileSync(
      more,
      readFileSync(more, "utf8").replace(
        "title: More about the fixture",
        "title: More about the fixture\ndescription: What a reader sees.\nagentSummary: What an agent reads.",
      ),
    );
    writeFileSync(
      join(site.dir, "content/guides/later.md"),
      "---\ntitle: Not yet\ndraft: true\n---\n\nA draft.\n",
    );
    out = (await buildSite({ siteDir: site.dir, logLevel: "error" })).outDir;
  });
  afterAll(() => site.done());

  it("lists the site and its pages by the navigation's groups in /llms.txt", () => {
    expect(read(join(out, "llms.txt"))).toBe(
      [
        "# Fixture Site",
        "",
        "> A site the kit's tests build",
        "",
        "Every page's full text, in one file: [llms-full.txt](https://fixture.example.com/llms-full.txt)",
        "",
        "## Pages",
        "",
        "- [Fixture Site](https://fixture.example.com/): The fixture's home page.",
        "",
        "## Guides",
        "",
        "- [Getting started](https://fixture.example.com/guides/start/): The first guide says hello from the fixture.",
        "- [More about the fixture](https://fixture.example.com/guides/more/): What an agent reads.",
        "",
      ].join("\n"),
    );
  });

  it("writes every page's Markdown to /llms-full.txt, without drafts or translations", () => {
    const full = read(join(out, "llms-full.txt"));
    expect(full).toContain(
      [
        "# Getting started",
        "",
        "URL: https://fixture.example.com/guides/start/",
        "",
        "The first guide says hello from the fixture.",
        "",
        ":::note",
      ].join("\n"),
    );
    expect(full).toContain("> What an agent reads.\n\nA second guide.");
    expect(full).not.toContain("A draft.");
    expect(full).not.toContain("Bien commencer");
  });
});

describe("site.json llms", () => {
  it("writes neither file with llms: false", async () => {
    const site = copyFixture("basic");
    try {
      const file = join(site.dir, "site.json");
      writeFileSync(file, JSON.stringify({ ...JSON.parse(read(file)), llms: false }));
      const { outDir } = await buildSite({ siteDir: site.dir, logLevel: "error" });
      expect(existsSync(join(outDir, "index.html"))).toBe(true);
      expect(existsSync(join(outDir, "llms.txt"))).toBe(false);
      expect(existsSync(join(outDir, "llms-full.txt"))).toBe(false);
    } finally {
      site.done();
    }
  });

  it("refuses public/llms.txt unless llms is false, naming the field", async () => {
    const site = copyFixture("basic");
    try {
      mkdirSync(join(site.dir, "public"), { recursive: true });
      writeFileSync(join(site.dir, "public", "llms.txt"), "# Mine\n");
      await expect(buildSite({ siteDir: site.dir, logLevel: "error" })).rejects.toThrow(
        /public\/llms\.txt: the kit writes this file; set site\.json llms to false/,
      );
    } finally {
      site.done();
    }
  });
});
