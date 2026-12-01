// Seam 4, the CLI: a git site whose config lists `api` packages. `build-all` reads the site from
// a bare clone (no checkout), yet TypeDoc needs the package's files on disk: the Node host writes
// the commit's files into a temporary folder, runs TypeDoc there and removes the folder. The
// reference pages equal those a local build of the same commit gives, nothing is written into
// the clone, the temporary folder is gone after the build. Nothing is installed: an import of a
// workspace sibling resolves as in an installed checkout, an npm import stays unresolved with a
// warning naming it, and a type error is still a problem naming the package.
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

// A package importing a sibling of its workspace through the sibling's `source` entry point (its
// `dist` is never built). A local checkout has the sibling installed (a pnpm workspace link); the
// git build installs nothing and still resolves it.
const SIBLING: Record<string, string> = {
  "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
  "packages/shapes/package.json": JSON.stringify({
    name: "@fixture/shapes",
    version: "1.0.0",
    type: "module",
    exports: { ".": { source: "./src/index.ts", default: "./dist/index.js" } },
  }),
  "packages/measure/package.json": JSON.stringify({
    name: "@fixture/measure",
    version: "1.0.0",
    type: "module",
    exports: { ".": "./src/index.ts" },
    dependencies: { "@fixture/shapes": "workspace:^" },
  }),
  "packages/measure/tsconfig.json": JSON.stringify({
    extends: "../../tsconfig.base.json",
    include: ["src"],
  }),
  "packages/measure/README.md": "# Measure\n\nMeasures shapes.\n",
  "packages/measure/src/index.ts": [
    `import { type Circle, area } from "@fixture/shapes";`,
    `/** Twice the area of a circle. */`,
    `export function double(shape: Circle): ReturnType<typeof area> { return 2 * area(shape); }`,
    ``,
  ].join("\n"),
};

it("resolves an import of a workspace sibling, giving the pages of a local installed build", async () => {
  const checkout = await servedProject(
    "sibling",
    { ...SHAPES, ...SIBLING },
    '{ "@fixture/measure": "packages/measure" }',
  );
  // The local checkout is installed: the sibling is linked into the package's node_modules.
  mkdirSync(join(checkout, "packages/measure/node_modules/@fixture"), { recursive: true });
  symlinkSync("../../../shapes", join(checkout, "packages/measure/node_modules/@fixture/shapes"));
  const repos = join(work, "sibling-repos");
  const registry = await fetchedRegistry("sibling", repos);
  const before = snapshot(repos);
  const temp = join(work, "sibling-tmp");
  mkdirSync(temp);
  const build = await run(
    ["build-all", registry, "--out", join(work, "sibling-out"), "--repos", repos],
    { TMPDIR: temp },
  );
  expect(build.stderr).toBe("");
  expect(build.code).toBe(0);
  const local = await run([
    "build",
    checkout,
    "--out",
    join(work, "sibling-local-out"),
    "--source",
    `root=${ROOT_SOURCE}`,
  ]);
  expect(local.stderr).toBe("");
  expect(local.code).toBe(0);
  const fromGit = Object.fromEntries(
    Object.entries(apiPages(join(work, "sibling-out/sibling"))).map(([path, html]) => [
      path,
      html.replace(/ · <!-- -->built from <code>[0-9a-f]+<\/code>/, ""),
    ]),
  );
  expect(fromGit["fixture-measure/double/index.html"]).toContain("Twice the area of a circle.");
  expect(fromGit["fixture-measure/double/index.html"]).toContain("Circle");
  expect(fromGit).toEqual(apiPages(join(work, "sibling-local-out")));
  expect(snapshot(repos)).toEqual(before);
  expect(readdirSync(temp)).toEqual([]);
}, 600_000);

it("builds the pages of a package importing an npm package that is not installed, with a warning naming it", async () => {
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
  expect(build.stderr).toBe(
    "⚠ broken: packages/broken: api: unresolved import '@fixture/missing' (src/index.ts:1), its types are shown unresolved\n",
  );
  expect(build.code).toBe(0);
  const pages = apiPages(join(work, "broken-out/broken"));
  expect(pages["fixture-broken/echo/index.html"]).toContain("Echoes.");
  expect(pages["fixture-broken/echo/index.html"]).toContain("Missing");
  expect(readdirSync(temp)).toEqual([]);
}, 600_000);

it("reports a problem naming a package with a type error, and cleans up", async () => {
  await servedProject(
    "noentry",
    {
      ...SHAPES,
      "packages/noentry/package.json": JSON.stringify({
        name: "@fixture/noentry",
        version: "1.0.0",
        type: "module",
        exports: { ".": "./src/index.ts" },
      }),
      "packages/noentry/tsconfig.json": JSON.stringify({
        extends: "../../tsconfig.base.json",
        include: ["src"],
      }),
      // A type error is no unresolved import: it still fails the package.
      "packages/noentry/src/index.ts": "/** Wrong. */\nexport const wrong: number = 'text';\n",
    },
    '{ "@fixture/noentry": "packages/noentry" }',
  );
  const repos = join(work, "noentry-repos");
  const registry = await fetchedRegistry("noentry", repos);
  const temp = join(work, "noentry-tmp");
  mkdirSync(temp);
  const build = await run(
    ["build-all", registry, "--out", join(work, "noentry-out"), "--repos", repos],
    { TMPDIR: temp },
  );
  expect(build.code).toBe(1);
  expect(build.stderr).toContain(
    "✗ noentry: packages/noentry: api: TypeDoc failed on packages/noentry",
  );
  expect(build.stderr).toContain("TS2322");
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
