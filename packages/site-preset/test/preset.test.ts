// The statewalker preset's rules, run by site-checks' `checkSource` over a complete fixture site:
// it passes, and each broken variant fails with a problem naming the file and the cause.

import { readFileSync } from "node:fs";
import { checkSource, type SiteConfigLike } from "@statewalker/site-checks";
import { describe, expect, it } from "vitest";
import statewalkerPreset, { createStatewalkerPreset } from "../src/index.ts";
import { completeConfig, completeSite, memFiles } from "./fixture.ts";

async function problemsOf(
  edit: (files: Record<string, string>, config: SiteConfigLike) => void = () => {},
  preset = statewalkerPreset,
) {
  const files = completeSite();
  const config = completeConfig();
  edit(files, config);
  return checkSource({ files: await memFiles(files), config, rules: preset.rules });
}

const CONFIG = "site/site.config.ts";

describe("the statewalker preset", () => {
  it("is named after its package and names the default tokens", () => {
    expect(statewalkerPreset.name).toBe("@statewalker/site-preset");
    expect(statewalkerPreset.tokens).toMatch(/tokens\.css$/);
  });

  it("gives the generator the same tokens as its tokens.css", () => {
    const file = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
    expect(statewalkerPreset.tokensCss).toBe(file);
  });

  it("finds no problem in a complete site", async () => {
    expect(await problemsOf()).toEqual([]);
  });

  it("reports a missing required section", async () => {
    expect(await problemsOf((f) => delete f["site/pages/architecture.md"])).toEqual([
      { page: CONFIG, message: "missing required section: Architecture" },
    ]);
  });

  it("takes a section from a nav group of that title, and the API reference from api", async () => {
    expect(
      await problemsOf((f, c) => {
        delete f["site/pages/concepts.md"];
        f["site/pages/ideas/greeting.md"] = f["site/pages/architecture.md"]!;
        c.nav = [{ title: "Concepts", children: [{ page: "ideas/greeting" }] }];
      }),
    ).toEqual([]);
    expect(await problemsOf((_f, c) => delete c.api)).toEqual([
      { page: CONFIG, message: "missing required section: API reference" },
    ]);
  });

  it("reports a page without a description", async () => {
    expect(
      await problemsOf((f) => {
        f["site/pages/concepts.md"] = f["site/pages/concepts.md"]!.replace(
          /^description:.*\n/m,
          "",
        );
      }),
    ).toEqual([{ page: "site/pages/concepts.md", message: "missing description" }]);
  });

  it("requires a tag vocabulary with a description for each tag", async () => {
    expect(await problemsOf((_f, c) => delete c.tags).then((p) => p.slice(-1))).toEqual([
      { page: CONFIG, message: "tags: declare the tag vocabulary, each tag with a description" },
    ]);
    expect(
      await problemsOf((_f, c) => {
        c.tags = { ...(c.tags as Record<string, string>), data: " " };
      }),
    ).toEqual([{ page: CONFIG, message: "tag data has no description" }]);
    expect(
      await problemsOf((_f, c) => {
        c.tags = Object.keys(c.tags as Record<string, string>);
      }),
    ).toEqual([
      { page: CONFIG, message: "tags: declare the tag vocabulary, each tag with a description" },
    ]);
  });

  it("reports a project glossary that redefines a root term", async () => {
    expect(
      await problemsOf((f) => {
        f["GLOSSARY.md"] += "\n**Live cell**: a cell that runs.\n";
      }),
    ).toEqual([
      {
        page: "GLOSSARY.md",
        message:
          'redefines the root glossary term "Live cell" (line 7): link to the root glossary instead',
      },
    ]);
  });

  it("finds root terms defined mid-paragraph and in any case", async () => {
    expect(
      await problemsOf((f) => {
        f["GLOSSARY.md"] += "\n**Snippet**: code. **library**: a package.\n";
      }),
    ).toEqual([
      {
        page: "GLOSSARY.md",
        message:
          'redefines the root glossary term "Snippet" (line 7): link to the root glossary instead',
      },
      {
        page: "GLOSSARY.md",
        message:
          'redefines the root glossary term "Library" (line 7): link to the root glossary instead',
      },
    ]);
  });

  it("lints a glossary page of the site too", async () => {
    expect(
      await problemsOf((f, c) => {
        c.repoFiles = { "README.md": "readme" };
        f["site/pages/glossary.md"] =
          "---\ntitle: Glossary\ndescription: Terms.\n---\n\n**Hub site**: our hub.\n";
      }),
    ).toEqual([
      {
        page: "site/pages/glossary.md",
        message:
          'redefines the root glossary term "Hub site" (line 6): link to the root glossary instead',
      },
    ]);
  });

  it("reads the root glossary from the site's sources, not from a copy", async () => {
    expect(await problemsOf((f) => delete f["sources/root/GLOSSARY.md"])).toEqual([
      {
        page: CONFIG,
        message:
          "root glossary not found: sources/root/GLOSSARY.md (mount statewalker-root as the source root)",
      },
    ]);
    // A copy elsewhere in the project changes nothing.
    expect(
      await problemsOf((f) => {
        f["site/GLOSSARY.md"] = f["sources/root/GLOSSARY.md"]!;
        delete f["sources/root/GLOSSARY.md"];
      }),
    ).toHaveLength(1);
  });

  it("reads the root glossary from another source when told", async () => {
    const preset = createStatewalkerPreset({
      rootGlossary: "sources/statewalker-root/GLOSSARY.md",
    });
    expect(
      await problemsOf((f) => {
        f["sources/statewalker-root/GLOSSARY.md"] = f["sources/root/GLOSSARY.md"]!;
        delete f["sources/root/GLOSSARY.md"];
        f["GLOSSARY.md"] += "\n**Demo**: a thing.\n";
      }, preset),
    ).toEqual([
      {
        page: "GLOSSARY.md",
        message:
          'redefines the root glossary term "Demo" (line 7): link to the root glossary instead',
      },
    ]);
  });
});
