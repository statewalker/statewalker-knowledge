// The static checks of a project on disk (what the CLI runs): the project is found from either
// its folder or its `site/` folder, and a config that does not load is a problem, not a crash.
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkProject } from "../src/node/index.ts";
import { FIXTURE_DIR } from "./fixture.ts";

// Under this package's node_modules, so `@statewalker/site-generator` resolves under vitest.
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
