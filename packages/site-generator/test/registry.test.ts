// The site registry (`sites.json`) as the core parses it: defaults, sources given as a string or
// an object, and the entries it refuses.
import { expect, it } from "vitest";
import { parseSiteRegistry } from "../src/sources/registry.ts";

it("parses sites with their sources, demos and statistics", () => {
  const registry = parseSiteRegistry(
    JSON.stringify({
      defaults: { statistics: { src: "https://stats.statewalker.com/script.js" } },
      sites: [
        {
          name: "hub",
          repo: ".",
          path: "hub",
          domain: "statewalker.com",
          sources: {
            root: "https://github.com/statewalker/statewalker-root.git",
            lib: { repo: "https://example.com/lib.git", ref: "v1", path: "docs", tokenEnv: "T" },
          },
          demos: ["demo.statewalker.com"],
          statistics: "abc",
        },
      ],
    }),
  );
  expect(registry.defaults.statistics?.src).toBe("https://stats.statewalker.com/script.js");
  expect(registry.sites[0]).toMatchObject({
    name: "hub",
    repo: ".",
    path: "hub",
    domain: "statewalker.com",
    demos: ["demo.statewalker.com"],
    statistics: "abc",
    sources: {
      root: { repo: "https://github.com/statewalker/statewalker-root.git" },
      lib: { repo: "https://example.com/lib.git", ref: "v1", path: "docs", tokenEnv: "T" },
    },
  });
});

it.each([
  [{}, /"sites" must be an array/],
  [{ sites: [{ repo: "." }] }, /sites\[0\]\.name is required/],
  [
    {
      sites: [
        { name: "a", repo: "." },
        { name: "a", repo: "." },
      ],
    },
    /two sites are named a/,
  ],
  [{ sites: [{ name: "a" }] }, /repo is required/],
  [{ sites: [{ name: "a", repo: "https://u:p@example.com/x.git" }] }, /must not carry credentials/],
  [
    { sites: [{ name: "a", repo: "https://:ghp_x@example.com/x.git" }] },
    /must not carry credentials/,
  ],
  [
    { sites: [{ name: "a", repo: ".", sources: { s: "https://:ghp_x@example.com/x.git" } }] },
    /must not carry credentials/,
  ],
  [
    { sites: [{ name: "a", repo: "https://exa mple.com:99999/x.git" }] },
    /^sites\.json: .*not a valid URL/,
  ],
  [{ sites: [{ name: "a", repo: ".", path: "../up" }] }, /must stay inside the repository/],
  [{ sites: [{ name: "a", repo: ".", ref: "main" }] }, /ref applies to a git URL only/],
])("refuses %j", (json, message) => {
  expect(() => parseSiteRegistry(JSON.stringify(json))).toThrow(message);
});

it("parses the privacy page every site's footer links", () => {
  const registry = parseSiteRegistry(
    JSON.stringify({
      defaults: { privacy: "https://statewalker.com/privacy/" },
      sites: [{ name: "a", repo: "." }],
    }),
  );
  expect(registry.defaults.privacy).toBe("https://statewalker.com/privacy/");
});

it("refuses a privacy page that is no http(s) URL", () => {
  expect(() =>
    parseSiteRegistry(
      JSON.stringify({ defaults: { privacy: "/privacy/" }, sites: [{ name: "a", repo: "." }] }),
    ),
  ).toThrow(/defaults\.privacy must be an http\(s\) URL/);
});
