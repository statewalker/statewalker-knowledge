// Seam 4, the CLI: `site-generator demos` over two sites, one whose `site.config.ts` imports a
// file that does not exist. That site is reported as the build reports it
// (`✗ <site>: site/site.config.ts: cannot resolve import "<spec>"`, no stack trace), the other
// site's demos still run, and the run exits 1 as for any other per-site failure.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "../src/hosts/cli.ts");
const ROOT_SOURCE = join(here, "../../site-preset/test/fixtures/root");

async function run(args: string[]) {
  return promisify(execFile)(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", cli, ...args],
    { cwd: here, maxBuffer: 1 << 24 },
  ).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (e: { code: number; stdout: string; stderr: string }) => e,
  );
}

/** A project made by `init` declaring one demo that builds and passes. */
async function projectWithDemo(dir: string, domain: string) {
  expect((await run(["init", dir, "--title", "Demo"])).code).toBe(0);
  const configPath = join(dir, "site/site.config.ts");
  const demos = `  demos: [
    {
      name: "hello",
      title: "Hello",
      domain: "${domain}",
      dir: "demos/hello",
      build: "mkdir -p dist && cp index.html dist/",
      outputs: "dist",
      test: "grep -q hello dist/index.html",
    },
  ],
`;
  writeFileSync(
    configPath,
    readFileSync(configPath, "utf8").replace("defineSite({\n", `defineSite({\n${demos}`),
  );
  mkdirSync(join(dir, "demos/hello"), { recursive: true });
  writeFileSync(join(dir, "demos/hello/index.html"), "<p>hello</p>\n");
  return configPath;
}

it("reports a site whose config imports a missing file and runs the other sites' demos", async () => {
  const work = mkdtempSync(join(tmpdir(), "site-generator-demos-config-"));
  const brokenConfig = await projectWithDemo(join(work, "broken"), "broken.demo.example.com");
  writeFileSync(
    brokenConfig,
    `import "./absent-settings.ts";\n${readFileSync(brokenConfig, "utf8")}`,
  );
  await projectWithDemo(join(work, "healthy"), "healthy.demo.example.com");
  mkdirSync(join(work, "sites"));
  const registry = join(work, "sites/sites.json");
  writeFileSync(
    registry,
    JSON.stringify({
      sites: [
        {
          name: "broken",
          repo: "../broken",
          demos: ["broken.demo.example.com"],
          sources: { root: ROOT_SOURCE },
        },
        {
          name: "healthy",
          repo: "../healthy",
          demos: ["healthy.demo.example.com"],
          sources: { root: ROOT_SOURCE },
        },
      ],
    }),
  );
  const out = join(work, "demos-out");
  const result = await run(["demos", registry, "--out", out, "--work", join(work, "demo-work")]);
  expect(result.code).toBe(1);
  expect(result.stderr).toMatch(
    /^✗ broken: site\/site\.config\.ts: cannot resolve import "\.\/absent-settings\.ts"$/m,
  );
  expect(result.stderr).not.toMatch(/^\s+at /m);
  expect(result.stderr).not.toContain("Build failed");
  expect(result.stdout).toMatch(/^✓ healthy\/hello: published/m);
  expect(readFileSync(join(out, "healthy.demo.example.com/index.html"), "utf8")).toBe(
    "<p>hello</p>\n",
  );
  expect(existsSync(join(out, "broken.demo.example.com"))).toBe(false);
}, 300_000);
