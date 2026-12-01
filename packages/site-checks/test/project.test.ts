// The static checks of a project on disk (what the CLI runs): the project is found from either
// its folder or its `site/` folder, and a config that does not load is a problem, not a crash.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkProject } from "../src/node/index.ts";
import { FIXTURE_DIR } from "./fixture.ts";

// Scratch projects go under this package's node_modules (ignored by git).
const cache = join(FIXTURE_DIR, "../../../node_modules/.cache");

function copyFixture(): string {
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, "site-checks-project-"));
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  return dir;
}

describe("checkProject()", () => {
  it("checks the fixture from the project folder and from its site/ folder", async () => {
    expect(await checkProject(FIXTURE_DIR)).toMatchObject({ problems: [], pages: 4 });
    expect(await checkProject(join(FIXTURE_DIR, "site"))).toMatchObject({
      project: FIXTURE_DIR,
      problems: [],
    });
  });

  it("reports a config that does not load", async () => {
    const dir = copyFixture();
    writeFileSync(join(dir, "site/site.config.ts"), "export default {;\n");
    const { problems } = await checkProject(dir);
    expect(problems).toEqual([
      { page: "site/site.config.ts", message: expect.stringMatching(/^does not load: /) },
    ]);
  });
});

describe("checkProject() presets", () => {
  const withPreset = (preset: string) => {
    const dir = copyFixture();
    const path = join(dir, "site/site.config.ts");
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace("defineSite({", `defineSite({\n  preset: "${preset}",`),
    );
    return dir;
  };
  const preset = {
    name: "@demo/preset",
    rules: [{ name: "no guide", check: () => [{ page: "site", message: "from the preset" }] }],
  };

  it("runs the rules of the preset the config names", async () => {
    const { problems } = await checkProject(withPreset("@demo/preset"), {
      presets: { "@demo/preset": preset },
    });
    expect(problems).toEqual([{ page: "site", message: "from the preset" }]);
  });

  it("imports a preset the project has installed", async () => {
    const dir = withPreset("@demo/installed-preset");
    const pkg = join(dir, "node_modules/@demo/installed-preset");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      join(pkg, "package.json"),
      JSON.stringify({ name: "@demo/installed-preset", type: "module", exports: "./index.js" }),
    );
    writeFileSync(
      join(pkg, "index.js"),
      'export default { name: "@demo/installed-preset", rules: [{ name: "r", check: () => [{ page: "x", message: "installed" }] }] };\n',
    );
    expect((await checkProject(dir)).problems).toEqual([{ page: "x", message: "installed" }]);
  });

  it("reports a preset it cannot find", async () => {
    expect((await checkProject(withPreset("@demo/nowhere"))).problems).toEqual([
      {
        page: "site/site.config.ts",
        message: "preset not found: @demo/nowhere (install it in the project)",
      },
    ]);
  });

  it("runs the type check it is given, with the project and its config", async () => {
    const calls: unknown[] = [];
    const { problems } = await checkProject(FIXTURE_DIR, {
      typecheck: async ({ project, config }) => {
        calls.push([project, (config as { title: string }).title]);
        return [{ page: "site/pages/index.md", message: "type error" }];
      },
    });
    expect(calls).toEqual([[FIXTURE_DIR, "Demo project"]]);
    expect(problems).toEqual([{ page: "site/pages/index.md", message: "type error" }]);
  });
});
