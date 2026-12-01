// `site-generator init`: writes a minimal `site/` that passes `site-generator check` with the
// statewalker preset, and never overwrites an existing `site/`.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "../src/hosts/cli.ts");
const ROOT_SOURCE = join(here, "../../site-preset/test/fixtures/root");

async function run(...args: string[]) {
  return promisify(execFile)(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", cli, ...args],
    { cwd: here },
  ).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (e: { code: number; stdout: string; stderr: string }) => e,
  );
}

const emptyProject = () => {
  const dir = join(mkdtempSync(join(tmpdir(), "site-generator-init-")), "my-lib");
  mkdirSync(dir);
  return dir;
};

describe("site-generator init", () => {
  it("writes site.config.ts and the required section pages, which pass the preset's checks", async () => {
    const dir = emptyProject();
    const init = await run("init", dir);
    expect(init.code).toBe(0);
    for (const page of ["index", "getting-started", "concepts", "architecture", "api", "glossary"])
      expect(existsSync(join(dir, `site/pages/${page}.md`))).toBe(true);
    const config = readFileSync(join(dir, "site/site.config.ts"), "utf8");
    expect(config).toContain('preset: "@statewalker/site-preset"');
    expect(config).toContain('title: "my-lib"');

    const check = await run("check", dir, "--source", `root=${ROOT_SOURCE}`);
    expect(check.stderr).toBe("");
    expect(check.code).toBe(0);
    expect(check.stdout).toMatch(/^✓ check: 6 pages, 0 problems/m);
  }, 120_000);

  it("refuses to overwrite an existing site/", async () => {
    const dir = emptyProject();
    mkdirSync(join(dir, "site"));
    writeFileSync(join(dir, "site/site.config.ts"), "// mine\n");
    const init = await run("init", dir);
    expect(init.code).toBe(2);
    expect(init.stderr).toContain("site-generator: site/ already exists");
    expect(readFileSync(join(dir, "site/site.config.ts"), "utf8")).toBe("// mine\n");
    expect(existsSync(join(dir, "site/pages"))).toBe(false);
  }, 120_000);
});
