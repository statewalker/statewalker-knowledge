import { describe, expect, it } from "vitest";
import { parseSiteConfig, SiteConfigError } from "../src/site-config.ts";

const issues = (value: unknown) => {
  try {
    parseSiteConfig(value);
  } catch (error) {
    expect(error).toBeInstanceOf(SiteConfigError);
    return (error as SiteConfigError).issues;
  }
  throw new Error("expected the configuration to be refused");
};

describe("site.json", () => {
  it("takes a minimal site", () => {
    expect(parseSiteConfig({ title: "T" })).toEqual({ title: "T", nav: [] });
  });

  it("names the field of a missing title", () => {
    expect(issues({ nav: [] }).map((i) => i.path)).toEqual(["title"]);
  });

  it("names a nested nav field", () => {
    const found = issues({
      title: "T",
      nav: [{ page: "" }, { label: "G", items: [{ page: "a" }, { pgae: "b" }] }],
    });
    expect(found.map((i) => i.path)).toContain("nav[1].items[1]");
  });

  it("refuses unknown top-level fields", () => {
    expect(issues({ title: "T", titel: "x" }).map((i) => i.path)).toEqual([""]);
    expect(issues({ title: "T", titel: "x" })[0]?.message).toMatch(/titel/);
  });

  it("takes module aliases for the cells: a specifier to a path in the site folder", () => {
    expect(
      parseSiteConfig({ title: "T", aliases: { "cloudflare:workers": "lib/workers.ts" } }).aliases,
    ).toEqual({ "cloudflare:workers": "lib/workers.ts" });
    expect(issues({ title: "T", aliases: { "x:y": "" } }).map((i) => i.path)).toEqual([
      "aliases.x:y",
    ]);
    expect(issues({ title: "T", aliases: { "x:y": "/abs/path.ts" } }).map((i) => i.path)).toEqual([
      "aliases.x:y",
    ]);
  });

  it("checks defaultLocale against locales", () => {
    expect(
      issues({ title: "T", locales: { root: { label: "English" } }, defaultLocale: "fr" }).map(
        (i) => i.path,
      ),
    ).toEqual(["defaultLocale"]);
  });

  it("builds edit links from repo, branch and sitePath", async () => {
    const { editBaseUrl } = await import("../src/starlight.ts");
    expect(editBaseUrl(parseSiteConfig({ title: "T", repo: "o/r" }))).toBe(
      "https://github.com/o/r/edit/main/site/content/",
    );
    expect(
      editBaseUrl(
        parseSiteConfig({ title: "T", repo: "o/r", branch: "dev", sitePath: "/docs/site/" }),
      ),
    ).toBe("https://github.com/o/r/edit/dev/docs/site/content/");
  });

  it("checks repo and url", () => {
    expect(
      issues({ title: "T", repo: "no-owner", url: "nope" })
        .map((i) => i.path)
        .sort(),
    ).toEqual(["repo", "url"]);
  });

  it("takes llms: false, or sections of links for llms.txt", () => {
    expect(parseSiteConfig({ title: "T", llms: false }).llms).toBe(false);
    const sections = [
      {
        title: "Elsewhere",
        links: [
          { link: "https://example.com/spec", label: "Spec", description: "The format." },
          { link: "/guides/", label: "Guides" },
        ],
      },
    ];
    expect(parseSiteConfig({ title: "T", llms: { sections } }).llms).toEqual({ sections });
  });

  it("names the field of a bad llms section", () => {
    expect(issues({ title: "T", llms: true }).map((i) => i.path)).toEqual(["llms"]);
    expect(
      issues({ title: "T", llms: { sections: [{ title: "S", links: [{ link: "/a/" }] }] } }).map(
        (i) => i.path,
      ),
    ).toEqual(["llms.sections[0].links[0].label"]);
    expect(issues({ title: "T", llms: { section: [] } }).map((i) => i.path)).toEqual(["llms"]);
  });
});
