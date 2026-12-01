// `pnpm dlx @statewalker/site-checks <site dir>` in a project that does not depend on it: the
// package is packed as it would be published, run through `pnpm dlx` from a temporary project,
// and the project's package.json is left as it was. Needs the npm registry (the package's
// dependencies are installed into pnpm's dlx cache).
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { beforeAll, describe, expect, it } from "vitest";
import { FIXTURE_DIR } from "./fixture.ts";

const run = promisify(execFile);
const pkgDir = join(dirname(fileURLToPath(import.meta.url)), "..");
let tarball: string;

beforeAll(async () => {
  const dest = mkdtempSync(join(tmpdir(), "site-checks-pack-"));
  await run("pnpm", ["pack", "--pack-destination", dest], { cwd: pkgDir });
  tarball = join(dest, readdirSync(dest).find((f) => f.endsWith(".tgz"))!);
}, 300_000);

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "site-checks-project-"));
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  return dir;
}

async function dlx(cwd: string, ...args: string[]) {
  try {
    const { stdout, stderr } = await run(
      "pnpm",
      ["--package", tarball, "dlx", "site-checks", ...args],
      { cwd, env: { ...process.env, npm_config_store_dir: undefined } },
    );
    return { code: 0, stdout, stderr };
  } catch (e) {
    const err = e as { code: number; stdout: string; stderr: string };
    return { code: err.code, stdout: err.stdout, stderr: err.stderr };
  }
}

describe("pnpm dlx site-checks", () => {
  it("checks a project's site/ folder without adding a dependency", async () => {
    const dir = project();
    const before = readFileSync(join(dir, "package.json"), "utf8");
    const { code, stdout, stderr } = await dlx(dir, "site");
    // stderr carries pnpm's own install progress; no problem line may be among it.
    expect(stderr).not.toContain("✗");
    expect(code).toBe(0);
    expect(stdout).toMatch(/✓ static checks: 4 pages, 0 problems/);
    expect(readFileSync(join(dir, "package.json"), "utf8")).toBe(before);
    expect(readdirSync(dir)).not.toContain("node_modules");
  }, 300_000);

  it("fails with a problem naming the page and the cause", async () => {
    const dir = project();
    const page = join(dir, "site/pages/guide/getting-started.md");
    writeFileSync(page, readFileSync(page, "utf8").replace("#greet", "#farewell"));
    const { code, stderr } = await dlx(dir, "site");
    expect(code).toBe(1);
    expect(stderr).toContain(
      "✗ site/pages/guide/getting-started.md: snippet region not found: packages/greeter/src/index.ts#farewell (line 17)",
    );
  }, 300_000);
});
