// `pnpm dlx @statewalker/site-checks <site dir>` in a project that does not depend on it: the
// package is packed as it would be published, run through `pnpm dlx` from a temporary project,
// and the project's package.json is left as it was. Needs the npm registry (the package's
// dependencies are installed into pnpm's dlx cache).
//
// The workspace packages site-checks depends on (notebook-build) are packed too, and the packed
// manifest points at their tarballs: the test runs the code of this commit, not what npm has. A
// version pull request bumps notebook-build before it is published, so `^<new version>` would
// not be on npm yet.
import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { beforeAll, describe, expect, it } from "vitest";
import { FIXTURE_DIR } from "./fixture.ts";

const run = promisify(execFile);
const pkgDir = join(dirname(fileURLToPath(import.meta.url)), "..");
let tarball: string;

/** Packs the package in `dir` into a new folder of `root`; returns the tarball's path. */
async function pack(dir: string, root: string): Promise<string> {
  const dest = mkdtempSync(join(root, "pack-"));
  await run("pnpm", ["pack", "--pack-destination", dest], { cwd: dir });
  return join(dest, readdirSync(dest).find((f) => f.endsWith(".tgz")) as string);
}

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), "site-checks-pack-"));
  const own = await pack(pkgDir, root);
  // The packed manifest names its workspace dependencies by version; point them at tarballs of
  // this commit's packages instead.
  const workspaceDeps = Object.entries(
    (
      JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as {
        dependencies?: Record<string, string>;
      }
    ).dependencies ?? {},
  ).filter(([, range]) => range.startsWith("workspace:"));
  const local: Record<string, string> = {};
  for (const [name] of workspaceDeps)
    local[name] = `file:${await pack(join(pkgDir, "..", name.split("/")[1] as string), root)}`;
  const unpacked = join(root, "site-checks");
  mkdirSync(unpacked);
  await run("tar", ["-xzf", own, "-C", unpacked]);
  const manifestPath = join(unpacked, "package", "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    dependencies?: Record<string, string>;
  };
  manifest.dependencies = { ...manifest.dependencies, ...local };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  tarball = join(root, "site-checks-local.tgz");
  await run("tar", ["-czf", tarball, "-C", unpacked, "package"]);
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
    // (pnpm marks its own deprecation notices with ✗ too)
    expect(stderr.split("\n").filter((l) => l.includes("✗") && !/deprecated/.test(l))).toEqual([]);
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
