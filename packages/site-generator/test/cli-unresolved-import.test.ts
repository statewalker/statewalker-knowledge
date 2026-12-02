// Seam 4: a cell importing what the bundler cannot resolve is a problem of its page, reported as
// the other build problems are (`✗ <page>: …`, a failing summary, exit 1), not a stack trace.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { FIXTURE } from "./fixture.ts";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "../src/hosts/cli.ts");

it("reports an unresolvable cell import as a problem of its page and exits 1", async () => {
  const work = mkdtempSync(join(tmpdir(), "site-generator-unresolved-"));
  const files = {
    ...FIXTURE,
    "site/pages/plot.md": [
      `---`,
      `title: Plot`,
      `description: A page whose cell imports a package the registry does not have.`,
      `tags: [cells]`,
      `---`,
      ``,
      `# Plot`,
      ``,
      "```js",
      `import * as Plot from "npm:@site-generator-fixture/absent"`,
      "```",
      ``,
    ].join("\n"),
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(work, "project", path)), { recursive: true });
    writeFileSync(join(work, "project", path), text);
  }
  const result = await promisify(execFile)(
    process.execPath,
    [
      "--experimental-strip-types",
      "--no-warnings",
      cli,
      "build",
      join(work, "project"),
      "--out",
      join(work, "out"),
    ],
    { cwd: here },
  ).then(
    (r) => ({ code: 0, stdout: r.stdout, stderr: r.stderr }),
    (e: { code: number; stdout: string; stderr: string }) => e,
  );
  expect(result.code).toBe(1);
  expect(result.stderr).toMatch(
    /^✗ site\/pages\/plot\.md: cannot resolve import "npm:@site-generator-fixture\/absent": .*404/m,
  );
  expect(result.stderr).not.toMatch(/^\s+at /m);
  expect(result.stderr).not.toContain("Build failed");
  expect(result.stdout).toMatch(/^✗ build: \d+ pages, \d+ live cells, 1 problems, /m);
  expect(existsSync(join(work, "out/plot/index.html"))).toBe(false);
}, 300_000);

/** Runs `site-generator build` over the fixture with `files` added or replaced. */
async function buildWith(files: Record<string, string>) {
  const work = mkdtempSync(join(tmpdir(), "site-generator-unresolved-"));
  for (const [path, text] of Object.entries({ ...FIXTURE, ...files })) {
    mkdirSync(dirname(join(work, "project", path)), { recursive: true });
    writeFileSync(join(work, "project", path), text);
  }
  const result = await promisify(execFile)(
    process.execPath,
    [
      "--experimental-strip-types",
      "--no-warnings",
      cli,
      "build",
      join(work, "project"),
      "--out",
      join(work, "out"),
    ],
    { cwd: here },
  ).then(
    (r) => ({ code: 0, stdout: r.stdout, stderr: r.stderr }),
    (e: { code: number; stdout: string; stderr: string }) => e,
  );
  return { ...result, out: join(work, "out") };
}

it("reports an unresolvable import of site.config.ts as a problem of the config and exits 1", async () => {
  const result = await buildWith({
    "site/site.config.ts": `import "./absent-settings.ts";\n${FIXTURE["site/site.config.ts"]}`,
  });
  expect(result.code).toBe(1);
  expect(result.stderr).toMatch(
    /^✗ site\/site\.config\.ts: cannot resolve import "\.\/absent-settings\.ts"$/m,
  );
  expect(result.stderr).not.toMatch(/^\s+at /m);
  expect(result.stderr).not.toContain("Build failed");
  expect(result.stdout).toMatch(/^✗ build: \d+ pages, \d+ live cells, 1 problems, /m);
  expect(existsSync(join(result.out, "index.html"))).toBe(false);
}, 300_000);

it("reports an unresolvable import of a data loader as a problem of the loader and exits 1", async () => {
  const result = await buildWith({
    "site/data/numbers.json.ts": [
      `import { numbers } from "./absent-numbers.ts";`,
      `export default () => numbers;`,
      ``,
    ].join("\n"),
  });
  expect(result.code).toBe(1);
  expect(result.stderr).toMatch(
    /^✗ site\/data\/numbers\.json\.ts: cannot resolve import "\.\/absent-numbers\.ts"$/m,
  );
  expect(result.stderr).not.toMatch(/^\s+at /m);
  expect(result.stderr).not.toContain("Build failed");
  expect(result.stdout).toMatch(/^✗ build: \d+ pages, \d+ live cells, 1 problems, /m);
  expect(existsSync(join(result.out, "index.html"))).toBe(false);
  expect(existsSync(join(result.out, "data/numbers.json"))).toBe(false);
}, 300_000);
