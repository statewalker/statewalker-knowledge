// The Node `build` CLI runs `@statewalker/site-checks`' static checks before it builds: a broken
// project stops there, with each problem naming the page and the cause.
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

it("stops before building when the static checks report problems", async () => {
  const work = mkdtempSync(join(tmpdir(), "site-generator-checks-"));
  const files = {
    ...FIXTURE,
    "site/pages/index.md": `${FIXTURE["site/pages/index.md"]}\n\`\`\`ts src="src/gone.ts#main"\n\`\`\`\n`,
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
    () => ({ code: 0, stderr: "" }),
    (e: { code: number; stderr: string }) => e,
  );
  expect(result.code).toBe(1);
  expect(result.stderr).toMatch(
    /^✗ site\/pages\/index\.md: snippet file not found: src\/gone\.ts \(line \d+\)$/m,
  );
  expect(existsSync(join(work, "out/index.html"))).toBe(false);
}, 120_000);
