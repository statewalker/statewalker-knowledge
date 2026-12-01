// Seam 4, the CLI: `site-generator build-all <sites.json URI>` and `build <uri> --site <name>` over
// a fixture registry with a local-path entry and a git entry served by native `git http-backend`
// (test/git-server.ts): `fetch` alone takes the private remote's token and updates the bare
// clones, `build-all` then builds both sites from the clones without the token and without one
// git request, extra sources are mounted under `sources/<name>/`, a second fetch is incremental,
// and `build.json` records the repository, commit and build time.
import { execFile } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type GitServer, git, serveGit } from "./git-server.ts";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "../src/hosts/cli.ts");
const ROOT_SOURCE = join(here, "../../site-preset/test/fixtures/root");
const TOKEN = `tok-${Math.random().toString(36).slice(2)}`;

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

/** Every file under `dir`, as text. */
function allText(dir: string): string {
  let text = "";
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) text += readFileSync(join(entry.parentPath, entry.name), "latin1");
  }
  return text;
}

let work: string;
let server: GitServer;
let registry: string;
let out: string;
let repos: string;
let libWork: string;
let localCommit: string;

const buildJson = (site: string) =>
  JSON.parse(readFileSync(join(out, site, "build.json"), "utf8")) as {
    repo: string;
    commit: string;
    builtAt: string;
  };

beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), "site-generator-build-all-"));
  const served = join(work, "served");
  mkdirSync(served);
  server = await serveGit(served, { tokens: { "lib.git": TOKEN } });

  // The local-path entry: a project in a git checkout, as a workflow's checkout is.
  const local = join(work, "local");
  expect((await run(["init", local, "--title", "Local"])).code).toBe(0);
  git(local, "init", "-q", "--initial-branch=main");
  git(local, "add", "-A");
  git(local, "commit", "-q", "-m", "local site");
  localCommit = git(local, "rev-parse", "HEAD");

  // An extra source: a public repository.
  git(served, "init", "-q", "--bare", "--initial-branch=main", "notes.git");
  const notes = join(work, "notes-work");
  git(work, "clone", "-q", join(served, "notes.git"), notes);
  writeFileSync(join(notes, "NOTES.md"), "Notes from the extra source.\n");
  git(notes, "add", "-A");
  git(notes, "commit", "-q", "-m", "notes");
  git(notes, "push", "-q", "origin", "HEAD:refs/heads/main");

  // The git entry: a private repository whose project sits in project/ on its docs branch only.
  git(served, "init", "-q", "--bare", "--initial-branch=trunk", "lib.git");
  libWork = join(work, "lib-work");
  git(work, "clone", "-q", join(served, "lib.git"), libWork);
  writeFileSync(join(libWork, "README.md"), "trunk has no site\n");
  git(libWork, "add", "-A");
  git(libWork, "commit", "-q", "-m", "trunk");
  git(libWork, "push", "-q", "origin", "HEAD:refs/heads/trunk");
  git(libWork, "checkout", "-q", "-b", "docs");
  const project = join(libWork, "project");
  expect((await run(["init", project, "--title", "Lib"])).code).toBe(0);
  appendFileSync(
    join(project, "site/pages/concepts.md"),
    '\nRevision one.\n\n```md src="sources/notes/NOTES.md"\n```\n',
  );
  mkdirSync(join(project, "site/data"));
  // A loader that reports whether the token's variable is visible to build-time code.
  writeFileSync(
    join(project, "site/data/env.json.ts"),
    "export default () => {\n" +
      "  const env = (globalThis as { process?: { env?: Record<string, string> } }).process?.env ?? {};\n" +
      '  return { tokenVariable: "SITES_TEST_TOKEN" in env };\n' +
      "};\n",
  );
  git(libWork, "add", "-A");
  git(libWork, "commit", "-q", "-m", "docs");
  git(libWork, "push", "-q", "origin", "HEAD:refs/heads/docs");

  mkdirSync(join(work, "sites"));
  registry = join(work, "sites/sites.json");
  writeFileSync(
    registry,
    JSON.stringify({
      defaults: {
        statistics: { src: "https://stats.example.com/script.js" },
        privacy: "https://hub.example.com/privacy/",
      },
      sites: [
        { name: "local-site", repo: "../local", sources: { root: ROOT_SOURCE } },
        {
          name: "git-site",
          repo: `${server.baseUrl}/lib.git`,
          ref: "docs",
          path: "project",
          tokenEnv: "SITES_TEST_TOKEN",
          statistics: "site-id",
          sources: { root: ROOT_SOURCE, notes: `${server.baseUrl}/notes.git` },
        },
      ],
    }),
  );
  out = join(work, "out");
  repos = join(work, "repos");
}, 120_000);
afterAll(() => server?.close());

describe("site-generator build-all", () => {
  it("refuses to build a git site whose clone `fetch` has not made", async () => {
    const build = await run(["build-all", registry, "--out", out, "--repos", repos]);
    expect(build.code).toBe(1);
    expect(build.stderr).toContain("✗ git-site:");
    expect(build.stderr).toContain("site-generator fetch");
    expect(server.requests).toEqual([]);
  }, 300_000);

  it("fetches the git sites with their token, then builds them from the clones", async () => {
    const fetched = await run(["fetch", registry, "--repos", repos], { SITES_TEST_TOKEN: TOKEN });
    expect(fetched.stderr).toBe("");
    expect(fetched.code).toBe(0);
    expect(fetched.stdout).toContain("lib.git refs/heads/docs");
    expect(fetched.stdout).toContain("notes.git HEAD");
    // fetch runs no site code: it builds nothing.
    expect(fetched.stdout).not.toMatch(/pages/);
    expect(existsSync(join(out, "git-site"))).toBe(false);
    expect(server.requests.some((r) => r.path.startsWith("/lib.git"))).toBe(true);
    server.requests.length = 0;

    const t0 = Date.now();
    // No token in build-all's environment: it never reads one.
    const build = await run(["build-all", registry, "--out", out, "--repos", repos]);
    expect(build.stderr).toBe("");
    expect(build.code).toBe(0);
    expect(build.stdout).toMatch(/✓ local-site:/);
    expect(build.stdout).toMatch(/✓ git-site:/);
    // build-all reads git sites from the clones only.
    expect(server.requests).toEqual([]);

    expect(existsSync(join(out, "local-site/index.html"))).toBe(true);
    const local = buildJson("local-site");
    expect(local.repo).toBe("../local");
    expect(local.commit).toBe(localCommit);

    const docs = git(libWork, "rev-parse", "docs");
    const built = buildJson("git-site");
    expect(built.repo).toBe(`${server.baseUrl}/lib.git`);
    expect(built.commit).toBe(docs);
    expect(Date.parse(built.builtAt)).toBeGreaterThanOrEqual(t0 - 1000);

    // ref and path: the docs branch's project/ folder; the extra source under sources/notes/.
    const concepts = readFileSync(join(out, "git-site/concepts/index.html"), "utf8");
    expect(concepts).toContain("Revision one.");
    expect(concepts).toContain("Notes from the extra source.");
    // The registry's statistics: the script's origin is in the CSP.
    expect(readFileSync(join(out, "git-site/_headers"), "utf8")).toContain(
      "https://stats.example.com",
    );
    // ... its script with the site's id, and the registry's privacy page in every footer.
    expect(concepts).toMatch(
      /<script[^>]*src="https:\/\/stats\.example\.com\/script\.js"[^>]*data-website-id="site-id"/,
    );
    expect(concepts).toContain('href="https://hub.example.com/privacy/"');
    // A site without a statistics id loads no script.
    expect(readFileSync(join(out, "local-site/index.html"), "utf8")).not.toContain(
      "stats.example.com",
    );

    expect(JSON.parse(readFileSync(join(out, "git-site/data/env.json"), "utf8"))).toEqual({
      tokenVariable: false,
    });
    expect(allText(out)).not.toContain(TOKEN);
  }, 300_000);

  it("never sends a token from build-all, even one set in its environment", async () => {
    server.requests.length = 0;
    const build = await run(["build-all", registry, "--out", out, "--repos", repos], {
      SITES_TEST_TOKEN: TOKEN,
    });
    expect(build.code).toBe(0);
    expect(build.stdout).toMatch(/✓ git-site:/);
    // It warns: site code can read its own process's environment.
    expect(build.stderr).toContain("SITES_TEST_TOKEN is set");
    expect(server.requests).toEqual([]);
    expect(server.requests.filter((r) => r.authorization !== undefined)).toEqual([]);
  }, 300_000);

  it("rebuilds one site from its new commit, fetching incrementally", async () => {
    const before = git(libWork, "rev-parse", "docs");
    writeFileSync(join(out, "local-site/marker"), "untouched");
    const concepts = join(libWork, "project/site/pages/concepts.md");
    writeFileSync(
      concepts,
      readFileSync(concepts, "utf8").replace("Revision one.", "Revision two."),
    );
    git(libWork, "commit", "-q", "-am", "revision two");
    git(libWork, "push", "-q", "origin", "HEAD:refs/heads/docs");
    const after = git(libWork, "rev-parse", "docs");
    server.requests.length = 0;

    const fetched = await run(["fetch", registry, "--site", "git-site", "--repos", repos], {
      SITES_TEST_TOKEN: TOKEN,
    });
    expect(fetched.stderr).toBe("");
    expect(fetched.code).toBe(0);
    // The fetch told the server what the bare clone already had.
    const posts = server.requests.filter(
      (r) => r.method === "POST" && r.path.startsWith("/lib.git"),
    );
    expect(posts.some((r) => r.body.includes(`have ${before}`))).toBe(true);

    server.requests.length = 0;
    const build = await run([
      "build",
      registry,
      "--site",
      "git-site",
      "--out",
      out,
      "--repos",
      repos,
    ]);
    expect(build.stderr).toBe("");
    expect(build.code).toBe(0);
    expect(server.requests).toEqual([]);
    expect(buildJson("git-site").commit).toBe(after);
    expect(readFileSync(join(out, "git-site/concepts/index.html"), "utf8")).toContain(
      "Revision two.",
    );
    expect(readFileSync(join(out, "local-site/marker"), "utf8")).toBe("untouched");
  }, 300_000);

  it("refuses a missing token, an unknown site and an --out that holds a project", async () => {
    const noToken = await run(["fetch", registry, "--site", "git-site", "--repos", repos]);
    expect(noToken.code).toBe(1);
    expect(noToken.stderr).toContain("the token SITES_TEST_TOKEN is not set");

    const unknown = await run(["build", registry, "--site", "nope", "--out", out]);
    expect(unknown.code).toBe(2);
    expect(unknown.stderr).toContain("no site named nope");
    const unknownFetch = await run(["fetch", registry, "--site", "nope", "--repos", repos]);
    expect(unknownFetch.code).toBe(2);
    expect(unknownFetch.stderr).toContain("no site named nope");

    const guard = await run([
      "build-all",
      registry,
      "--out",
      join(work, "local/site"),
      "--repos",
      repos,
    ]);
    expect(guard.code).toBe(2);
    expect(guard.stderr).toContain("emptying it would delete");
  }, 60_000);

  it("refuses an --out whose site folder holds something it did not build", async () => {
    const unrelated = join(work, "unrelated");
    mkdirSync(join(unrelated, "local-site"), { recursive: true });
    writeFileSync(join(unrelated, "local-site/README.md"), "an unrelated clone");
    const refused = await run(["build-all", registry, "--out", unrelated, "--repos", repos]);
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain("no build.json");
    expect(readFileSync(join(unrelated, "local-site/README.md"), "utf8")).toBe(
      "an unrelated clone",
    );
  }, 60_000);
});
