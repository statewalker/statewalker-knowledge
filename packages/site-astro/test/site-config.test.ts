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

  it("checks defaultLocale against locales", () => {
    expect(
      issues({ title: "T", locales: { root: { label: "English" } }, defaultLocale: "fr" }).map(
        (i) => i.path,
      ),
    ).toEqual(["defaultLocale"]);
  });

  it("checks repo and url", () => {
    expect(
      issues({ title: "T", repo: "no-owner", url: "nope" })
        .map((i) => i.path)
        .sort(),
    ).toEqual(["repo", "url"]);
  });
});
