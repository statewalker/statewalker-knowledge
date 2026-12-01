// The Node `build` CLI applies the preset a site names (statewalker-root#521): the preset's tokens
// in the built CSS, and root-term links read from the root glossary mounted with `--source root=`.
import { execFile } from "node:child_process";
import { appendFileSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, it } from "vitest";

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

it("build applies the named preset: its tokens and root-term links", async () => {
  const work = mkdtempSync(join(tmpdir(), "site-generator-preset-"));
  const project = join(work, "my-lib");
  expect((await run("init", project)).code).toBe(0);
  appendFileSync(
    join(project, "site/pages/concepts.md"),
    "\nEvery Root project keeps its plan in GitHub issues.\n",
  );

  const out = join(work, "out");
  const build = await run("build", project, "--out", out, "--source", `root=${ROOT_SOURCE}`);
  expect(build.stderr).toBe("");
  expect(build.code).toBe(0);

  const css = readdirSync(join(out, "_assets"))
    .filter((name) => name.endsWith(".css"))
    .map((name) => readFileSync(join(out, "_assets", name), "utf8"))
    .join("\n");
  expect(css).toContain("--background: oklch(0.99 0.003 250)");

  const concepts = readFileSync(join(out, "concepts/index.html"), "utf8");
  expect(concepts).toMatch(
    /<a [^>]*href="https:\/\/statewalker\.com\/glossary\/#term-root-project"/,
  );
}, 180_000);
