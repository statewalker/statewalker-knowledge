// `pnpm dlx site-checks runtime <built site>` from a temporary folder: the packed package drives
// Chromium from pnpm's dlx cache and passes on the kit's build, fails on a broken copy.
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { beforeAll, expect, it } from "vitest";
import { fixture } from "../test/fixture.ts";
import { buildProject } from "./build.ts";

const run = promisify(execFile);
const pkgDir = join(dirname(fileURLToPath(import.meta.url)), "..");
let tarball: string;
let dist: string;

beforeAll(async () => {
  const dest = mkdtempSync(join(tmpdir(), "site-checks-pack-"));
  await run("pnpm", ["pack", "--pack-destination", dest], { cwd: pkgDir });
  tarball = join(dest, readdirSync(dest).find((f) => f.endsWith(".tgz"))!);
  dist = await buildProject(fixture());
}, 600_000);

async function dlx(...args: string[]) {
  const cwd = mkdtempSync(join(tmpdir(), "site-checks-ci-"));
  try {
    const { stdout, stderr } = await run(
      "pnpm",
      ["--package", tarball, "dlx", "site-checks", ...args],
      { cwd },
    );
    return { code: 0, stdout, stderr };
  } catch (e) {
    const err = e as { code: number; stdout: string; stderr: string };
    return { code: err.code, stdout: err.stdout, stderr: err.stderr };
  }
}

it("passes on the kit's build", async () => {
  const { code, stdout, stderr } = await dlx(dist);
  // (pnpm marks its own deprecation notices with ✗ too)
  expect(stderr.split("\n").filter((l) => l.includes("✗") && !/deprecated/.test(l))).toEqual([]);
  expect(stdout).toMatch(/✓ runtime checks: \d+ checks, 0 failed/);
  expect(code).toBe(0);
});

it("fails on a broken copy, naming the page and the cause", async () => {
  const broken = mkdtempSync(join(tmpdir(), "site-checks-broken-"));
  cpSync(dist, broken, { recursive: true });
  const page = join(broken, "guide/live-cells/index.html");
  writeFileSync(
    page,
    readFileSync(page, "utf8").replace(
      "</body>",
      '<img src="https://cdn.example.com/x.png" alt=""></body>',
    ),
  );
  const { code, stderr } = await dlx("runtime", broken, "--page", "guide/live-cells");
  expect(stderr).toContain(
    "✗ /guide/live-cells/: nothing fetched off-origin: https://cdn.example.com/x.png",
  );
  expect(code).toBe(1);
});
