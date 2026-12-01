// Seam 4, the CLI: a git site whose config lists `api` packages. `build-all` reads the site from
// a bare clone (no checkout), yet TypeDoc needs the package's files on disk: the Node host writes
// the commit's files into a temporary folder, runs TypeDoc there and removes the folder. The
// reference pages equal those a local build of the same commit gives, nothing is written into
// the clone, the temporary folder is gone after the build, and a package whose types cannot be
// resolved is a problem naming it, as in a local build.
import { execFile } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type GitServer, git, serveGit } from "./git-server.ts";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "../src/hosts/cli.ts");
const ROOT_SOURCE = join(here, "../../site-preset/test/fixtures/root");

async function run(args: string[], env: Record<string, string> = {}) {
  return promisify(execFile)(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", cli, ...args],
    { cwd: here, env: { ...process.env, ...env }, maxBuffer: 1 << 24 },
  ).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (e: { code: number; stdout: string; stderr: string }) => e,
  );
}

/** Every file under `dir` (relative path -> size and mtime), to see that nothing changed. */
function snapshot(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    const path = join(entry.parentPath, entry.name);
    const stats = statSync(path);
    files[relative(dir, path)] = entry.isFile() ? `${stats.size} ${stats.mtimeMs}` : "dir";
  }
  return files;
}

/** The API reference pages of a built site: path under `api/` -> HTML. */
function apiPages(siteOut: string): Record<string, string> {
  const pages: Record<string, string> = {};
  const dir = join(siteOut, "api");
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile())
      pages[relative(dir, join(entry.parentPath, entry.name))] = readFileSync(
        join(entry.parentPath, entry.name),
        "utf8",
      );
  }
  return pages;
}

const SHAPES: Record<string, string> = {
  // The package's tsconfig extends one at the repository's root: TypeDoc must find it.
  "tsconfig.base.json": JSON.stringify({
    compilerOptions: { strict: true, module: "Preserve", noEmit: true, types: [] },
  }),
  "packages/shapes/package.json": JSON.stringify({
    name: "@fixture/shapes",
    version: "1.0.0",
    type: "module",
    exports: { ".": "./src/index.ts" },
  }),
  "packages/shapes/tsconfig.json": JSON.stringify({
    extends: "../../tsconfig.base.json",
    include: ["src"],
  }),
  "packages/shapes/README.md": "# Shapes\n\nGeometry for the fixture.\n",
  "packages/shapes/src/index.ts": [
    `/** A circle. */`,
    `export interface Circle { radius: number }`,
    `/** The area of a circle. */`,
    `export function area(shape: Circle): number { return Math.PI * shape.radius ** 2; }`,
    ``,
  ].join("\n"),
};

const BROKEN: Record<string, string> = {
  "packages/broken/package.json": JSON.stringify({
    name: "@fixture/broken",
    version: "1.0.0",
    type: "module",
    exports: { ".": "./src/index.ts" },
  }),
  "packages/broken/tsconfig.json": JSON.stringify({
    extends: "../../tsconfig.base.json",
    include: ["src"],
  }),
  "packages/broken/src/index.ts":
    'import type { Missing } from "@fixture/missing";\n/** Echoes. */\nexport function echo(x: Missing): Missing { return x; }\n',
};

let work: string;
let server: GitServer;
let served: string;

/** A git repository served as `<name>.git` whose site lists `api`; returns its checkout. */
async function servedProject(
  name: string,
  packages: Record<string, string>,
  api: string,
  links: Record<string, string> = {},
) {
  const checkout = join(work, `${name}-work`);
  expect((await run(["init", checkout, "--title", name])).code).toBe(0);
  const config = join(checkout, "site/site.config.ts");
  writeFileSync(
    config,
    readFileSync(config, "utf8").replace(/(\n {2}preset: [^\n]*\n)/, `$1  api: ${api},\n`),
  );
  for (const [path, text] of Object.entries(packages)) {
    mkdirSync(dirname(join(checkout, path)), { recursive: true });
    writeFileSync(join(checkout, path), text);
  }
  for (const [path, target] of Object.entries(links)) {
    mkdirSync(dirname(join(checkout, path)), { recursive: true });
    symlinkSync(target, join(checkout, path));
  }
  git(checkout, "init", "-q", "--initial-branch=main");
  git(checkout, "add", "-A");
  git(checkout, "commit", "-q", "-m", "site with an API reference");
  git(served, "init", "-q", "--bare", "--initial-branch=main", `${name}.git`);
  git(checkout, "push", "-q", join(served, `${name}.git`), "HEAD:refs/heads/main");
  return checkout;
}

/** A registry of one git site at `<name>.git`, fetched into `repos`. */
async function fetchedRegistry(name: string, repos: string) {
  mkdirSync(join(work, name));
  const registry = join(work, name, "sites.json");
  writeFileSync(
    registry,
    JSON.stringify({
      sites: [{ name, repo: `${server.baseUrl}/${name}.git`, sources: { root: ROOT_SOURCE } }],
    }),
  );
  const fetched = await run(["fetch", registry, "--repos", repos]);
  expect(fetched.stderr).toBe("");
  expect(fetched.code).toBe(0);
  return registry;
}

beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), "site-generator-build-all-api-"));
  served = join(work, "served");
  mkdirSync(served);
  server = await serveGit(served);
}, 60_000);
afterAll(() => server?.close());

describe("build-all of a git site with an API reference", () => {
  let checkout: string;
  let repos: string;
  let temp: string;
  let before: Record<string, string>;
  let build: { code: number; stdout: string; stderr: string };

  beforeAll(async () => {
    checkout = await servedProject("shapes", SHAPES, '{ "@fixture/shapes": "packages/shapes" }');
    repos = join(work, "shapes-repos");
    const registry = await fetchedRegistry("shapes", repos);
    before = snapshot(repos);
    temp = join(work, "shapes-tmp");
    mkdirSync(temp);
    build = await run(
      ["build-all", registry, "--out", join(work, "shapes-out"), "--repos", repos],
      {
        TMPDIR: temp,
      },
    );
  }, 600_000);

  it("builds the reference pages with no problem", () => {
    expect(build.stderr).toBe("");
    expect(build.code).toBe(0);
    const pages = apiPages(join(work, "shapes-out/shapes"));
    expect(pages["fixture-shapes/index.html"]).toContain("Geometry for the fixture.");
    expect(pages["fixture-shapes/area/index.html"]).toContain("The area of a circle.");
  });

  it("gives the pages a local build of the same commit gives", async () => {
    const local = await run([
      "build",
      checkout,
      "--out",
      join(work, "shapes-local-out"),
      "--source",
      `root=${ROOT_SOURCE}`,
    ]);
    expect(local.stderr).toBe("");
    expect(local.code).toBe(0);
    // A plain local build knows no commit: its footer lacks the "built from" note.
    const withoutCommit = (pages: Record<string, string>) =>
      Object.fromEntries(
        Object.entries(pages).map(([path, html]) => [
          path,
          html.replace(/ · <!-- -->built from <code>[0-9a-f]+<\/code>/, ""),
        ]),
      );
    const fromGit = apiPages(join(work, "shapes-out/shapes"));
    expect(Object.values(fromGit).join("")).toContain("built from <code>");
    expect(withoutCommit(fromGit)).toEqual(apiPages(join(work, "shapes-local-out")));
  }, 600_000);

  it("writes nothing into the bare clone and leaves no temporary files", () => {
    expect(snapshot(repos)).toEqual(before);
    expect(readdirSync(temp)).toEqual([]);
  });
});

it("reports a problem naming a package whose types cannot be resolved, and cleans up", async () => {
  await servedProject(
    "broken",
    { ...SHAPES, ...BROKEN },
    '{ "@fixture/broken": "packages/broken" }',
  );
  const repos = join(work, "broken-repos");
  const registry = await fetchedRegistry("broken", repos);
  const temp = join(work, "broken-tmp");
  mkdirSync(temp);
  const build = await run(
    ["build-all", registry, "--out", join(work, "broken-out"), "--repos", repos],
    { TMPDIR: temp },
  );
  expect(build.code).toBe(1);
  expect(build.stderr).toContain(
    "✗ broken: packages/broken: api: TypeDoc failed on packages/broken",
  );
  expect(build.stderr).toContain("Cannot find module '@fixture/missing'");
  // The message names the package in the repository, never the temporary folder.
  expect(build.stderr).not.toContain(temp);
  expect(readdirSync(temp)).toEqual([]);
}, 600_000);

it("follows a symbolic link inside the repository, as a local build does, and none outside", async () => {
  const linked: Record<string, string> = {
    "docs/linked.md": "# Linked\n\nDocumented through a link.\n",
    "packages/linked/package.json": JSON.stringify({
      name: "@fixture/linked",
      version: "1.0.0",
      type: "module",
      exports: { ".": "./src/index.ts" },
    }),
    "packages/linked/tsconfig.json": JSON.stringify({
      extends: "../../tsconfig.base.json",
      include: ["src"],
    }),
    "packages/linked/src/index.ts": "/** One. */\nexport const one = 1;\n",
  };
  const outside = join(work, "outside.md");
  writeFileSync(outside, "outside the repository");
  await servedProject(
    "linked",
    { "tsconfig.base.json": SHAPES["tsconfig.base.json"] as string, ...linked },
    '{ "@fixture/linked": "packages/linked" }',
    // The README is a link into the repository; the other links leave it.
    {
      "packages/linked/README.md": "../../docs/linked.md",
      "packages/linked/escape.md": "../../../../outside.md",
      "packages/linked/absolute.md": outside,
    },
  );
  const repos = join(work, "linked-repos");
  const registry = await fetchedRegistry("linked", repos);
  const temp = join(work, "linked-tmp");
  mkdirSync(temp);
  const build = await run(
    ["build-all", registry, "--out", join(work, "linked-out"), "--repos", repos],
    { TMPDIR: temp },
  );
  expect(build.stderr).toBe("");
  expect(build.code).toBe(0);
  const pages = apiPages(join(work, "linked-out/linked"));
  expect(pages["fixture-linked/index.html"]).toContain("Documented through a link.");
  expect(Object.values(pages).join("")).not.toContain("outside the repository");
  expect(readdirSync(temp)).toEqual([]);
}, 600_000);
