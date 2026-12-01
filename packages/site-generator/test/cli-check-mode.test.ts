// `site-generator check`: check mode runs the static checks, the rules of the preset the site
// names (with sources mounted under `sources/<name>/`), and the type check of the live cells
// against the project's workspace packages (`@statewalker/notebook-typecheck`).
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "../src/hosts/cli.ts");
const DEMO = join(here, "../../site-checks/test/fixtures/demo-repo");
const ROOT_SOURCE = join(here, "../../site-preset/test/fixtures/root");
const GS = "site/pages/guide/getting-started.md";

function project(edit: (dir: string) => void = () => {}): string {
  const dir = join(mkdtempSync(join(tmpdir(), "site-generator-check-")), "project");
  cpSync(DEMO, dir, { recursive: true });
  edit(dir);
  return dir;
}
const replace = (file: string, from: string, to: string) => {
  const before = readFileSync(file, "utf8");
  writeFileSync(file, before.replace(from, to));
  if (readFileSync(file, "utf8") === before) throw new Error(`edit did not apply to ${file}`);
};

async function check(...args: string[]) {
  return promisify(execFile)(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", cli, "check", ...args],
    { cwd: here },
  ).then(
    ({ stdout }) => ({ code: 0, stdout, stderr: "" }),
    (e: { code: number; stdout: string; stderr: string }) => e,
  );
}

describe("site-generator check", () => {
  it("passes a cell calling a workspace package correctly", async () => {
    const { code, stdout } = await check(project());
    expect(code).toBe(0);
    expect(stdout).toMatch(/^✓ check: 4 pages, 0 problems/m);
  }, 120_000);

  it("fails a cell calling a workspace package with a wrong argument type", async () => {
    const dir = project((d) => replace(join(d, GS), 'greet("site generator")', "greet(42)"));
    const { code, stderr } = await check(dir);
    expect(code).toBe(1);
    expect(stderr.trim().split("\n")).toEqual([
      `✗ ${GS}: type error (line 27:31): TS2345 Argument of type 'number' is not assignable to parameter of type 'string'.`,
    ]);
  }, 120_000);

  it("runs the statewalker preset, reading the root glossary through --source", async () => {
    const dir = project((d) => {
      replace(
        join(d, "site/site.config.ts"),
        "defineSite({",
        'defineSite({\n  preset: "@statewalker/site-preset",',
      );
      writeFileSync(join(d, "GLOSSARY.md"), "# Glossary\n\n**Live cell**: ours.\n");
    });
    const withSource = await check(dir, "--source", `root=${ROOT_SOURCE}`);
    expect(withSource.code).toBe(1);
    expect(withSource.stderr).toContain(
      '✗ GLOSSARY.md: redefines the root glossary term "Live cell" (line 3): link to the root glossary instead',
    );
    expect(withSource.stderr).toContain(
      "✗ site/site.config.ts: missing required section: Concepts",
    );
    const without = await check(dir);
    expect(without.stderr).toContain(
      "✗ site/site.config.ts: root glossary not found: sources/root/GLOSSARY.md (mount statewalker-root as the source root)",
    );
  }, 120_000);
});
