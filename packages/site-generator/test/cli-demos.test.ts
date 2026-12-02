// Seam 4, the CLI: `site-generator demos <sites.json URI>` over a fixture site declaring a demo
// whose test passes and one whose test is made to fail. Passing demos are published (one folder
// per origin), a failing one keeps its last good output and is marked failing in the status file,
// a run with no change in a demo's paths skips it, `--force` runs it anyway, the processes get a
// clean environment, and `build-all --demos` lists every demo with a published build on the site's
// index, a failing one marked as showing its last passing version (statewalker/statewalker-sites#38)
// (each link marked `data-demo` for the theme's `demo-launch` event). A git site's demos run from
// the bare clone `site-generator fetch` made: `demos` reads no token and sends no git request.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
const PUBLISH_KEY = `key-${Math.random().toString(36).slice(2)}`;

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

let work: string;
let project: string;
let registry: string;
let out: string;
const secrets = { SITES_TEST_TOKEN: TOKEN, SITES_PUBLISH_KEY: PUBLISH_KEY };
const demos = (...args: string[]) =>
  run(["demos", registry, "--out", out, "--work", join(work, "demo-work"), ...args], secrets);

interface Status {
  site: string;
  demos: Record<
    string,
    {
      domain: string;
      title: string;
      status: "passing" | "failing";
      error?: string;
      published?: { inputs: string; at: string };
    }
  >;
}
const status = () => JSON.parse(readFileSync(join(out, "_status/lib.json"), "utf8")) as Status;
const published = (domain: string, file: string) => readFileSync(join(out, domain, file), "utf8");

/** `env` output as a map (values may not hold newlines in this fixture). */
function parseEnv(text: string): Map<string, string> {
  const env = new Map<string, string>();
  for (const line of text.split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) env.set(line.slice(0, at), line.slice(at + 1));
  }
  return env;
}

beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), "site-generator-demos-"));
  project = join(work, "lib");
  expect((await run(["init", project, "--title", "Lib"])).code).toBe(0);
  const configPath = join(project, "site/site.config.ts");
  const demosConfig = `  demos: [
    {
      name: "greeter",
      title: "Greeter",
      description: "Says hello.",
      domain: "greeter.demo.example.com",
      dir: "demos/greeter",
      build: "mkdir -p dist && cp index.html dist/ && env > dist/build-env.txt",
      outputs: "dist",
      test: "env > dist/test-env.txt && grep -q hello dist/index.html",
      headers: { "X-Demo": "greeter" },
      env: { DEMO_MODE: "fixture" },
    },
    {
      name: "flaky",
      title: "Flaky",
      domain: "flaky.demo.example.com",
      dir: "demos/flaky",
      build: "mkdir -p dist && cp index.html dist/",
      outputs: "dist",
      test: "grep -q pass state.txt",
    },
  ],
`;
  writeFileSync(
    configPath,
    readFileSync(configPath, "utf8").replace("defineSite({\n", `defineSite({\n${demosConfig}`),
  );
  for (const [demo, html, state] of [
    ["greeter", "<p>hello v1</p>\n", "pass\n"],
    ["flaky", "<p>flaky v1</p>\n", "pass\n"],
  ] as const) {
    mkdirSync(join(project, "demos", demo), { recursive: true });
    writeFileSync(join(project, "demos", demo, "index.html"), html);
    writeFileSync(join(project, "demos", demo, "state.txt"), state);
  }
  mkdirSync(join(work, "sites"));
  registry = join(work, "sites/sites.json");
  writeFileSync(
    registry,
    JSON.stringify({
      sites: [
        {
          name: "lib",
          repo: "../lib",
          demos: ["greeter.demo.example.com", "flaky.demo.example.com"],
          sources: { root: ROOT_SOURCE },
        },
      ],
    }),
  );
  out = join(work, "demos-out");
}, 120_000);

describe("site-generator demos", () => {
  it("builds, tests and publishes each passing demo in a clean environment", async () => {
    const first = await demos();
    expect(first.stderr).toBe("");
    expect(first.code).toBe(0);
    expect(published("greeter.demo.example.com", "index.html")).toBe("<p>hello v1</p>\n");
    expect(published("flaky.demo.example.com", "index.html")).toBe("<p>flaky v1</p>\n");
    expect(published("greeter.demo.example.com", "_headers")).toContain("X-Demo: greeter");
    expect(status().demos.greeter?.status).toBe("passing");
    expect(status().demos.flaky?.status).toBe("passing");

    // The build and the test saw the declared variable and none of the CLI's secrets.
    for (const file of ["build-env.txt", "test-env.txt"]) {
      const text = published("greeter.demo.example.com", file);
      const env = parseEnv(text);
      expect(env.get("DEMO_MODE")).toBe("fixture");
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(PUBLISH_KEY);
      const shell = ["PWD", "OLDPWD", "SHLVL", "_"];
      const allowed = ["PATH", "HOME", "TMPDIR", "CI", "LANG", "DEMO_MODE", ...shell];
      expect([...env.keys()].filter((k) => !allowed.includes(k))).toEqual([]);
      expect(env.get("HOME")).not.toBe(process.env.HOME);
    }
  }, 300_000);

  it("keeps the last good output of a failing demo and marks it failing", async () => {
    writeFileSync(join(project, "demos/greeter/index.html"), "<p>hello v2</p>\n");
    writeFileSync(join(project, "demos/flaky/index.html"), "<p>flaky v2</p>\n");
    writeFileSync(join(project, "demos/flaky/state.txt"), "broken\n");
    const second = await demos();
    expect(second.code).toBe(1);
    expect(second.stderr).toContain("flaky");
    expect(published("greeter.demo.example.com", "index.html")).toBe("<p>hello v2</p>\n");
    expect(published("flaky.demo.example.com", "index.html")).toBe("<p>flaky v1</p>\n");
    const s = status();
    expect(s.demos.greeter?.status).toBe("passing");
    expect(s.demos.flaky?.status).toBe("failing");
    expect(s.demos.flaky?.error).toMatch(/test/);
  }, 300_000);

  it("skips a demo whose paths did not change, unless forced", async () => {
    writeFileSync(join(out, "greeter.demo.example.com/marker"), "untouched");
    const third = await demos();
    expect(third.stdout).toMatch(/greeter: skipped/);
    expect(third.stdout).toMatch(/flaky: skipped/);
    expect(published("greeter.demo.example.com", "marker")).toBe("untouched");
    expect(status().demos.flaky?.status).toBe("failing");

    const forced = await demos("--force");
    expect(forced.stdout).not.toMatch(/greeter: skipped/);
    expect(existsSync(join(out, "greeter.demo.example.com/marker"))).toBe(false);
  }, 300_000);

  it("refuses a demo whose domain the registry does not list", async () => {
    const reg = JSON.parse(readFileSync(registry, "utf8"));
    const other = join(work, "sites/other.json");
    reg.sites[0].demos = ["greeter.demo.example.com"];
    writeFileSync(other, JSON.stringify(reg));
    const otherOut = join(work, "other-out");
    const result = await run(
      ["demos", other, "--out", otherOut, "--work", join(work, "other-work")],
      secrets,
    );
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("flaky.demo.example.com");
    expect(existsSync(join(otherOut, "flaky.demo.example.com"))).toBe(false);
    expect(existsSync(join(otherOut, "greeter.demo.example.com/index.html"))).toBe(true);
  }, 300_000);

  it("lists each demo with a published build, marking a failing one", async () => {
    const siteOut = join(work, "site-out");
    const build = await run(["build-all", registry, "--out", siteOut, "--demos", out], secrets);
    expect(build.stderr).toBe("");
    expect(build.code).toBe(0);
    const index = readFileSync(join(siteOut, "lib/demos/index.html"), "utf8");
    expect(index).toContain("https://greeter.demo.example.com/");
    expect(index).toContain("Says hello.");
    // flaky failed its latest run but its last passing build (v1) is still published: listed,
    // marked as showing that version.
    expect(index).toMatch(
      /<li class="demo-failing"><a href="https:\/\/flaky\.demo\.example\.com\/"[^>]* data-demo="flaky"/,
    );
    expect(index).toContain("its latest version fails its tests; this is the last passing one");
    expect(index).not.toMatch(/<li class="demo-failing"><a href="https:\/\/greeter/);
    // The theme's statistics report a `demo-launch` event for links marked with the demo's name.
    expect(index).toMatch(
      /<a href="https:\/\/greeter\.demo\.example\.com\/"[^>]* data-demo="greeter"/,
    );
  }, 300_000);
});

describe("site-generator demos from a git clone", () => {
  let server: GitServer;
  let gitRegistry: string;
  let repos: string;
  let gitOut: string;
  let gitWork: string;
  const runGitDemos = (env: Record<string, string> = {}) =>
    run(["demos", gitRegistry, "--out", gitOut, "--work", gitWork, "--repos", repos], env);

  beforeAll(async () => {
    const base = mkdtempSync(join(tmpdir(), "site-generator-demos-git-"));
    const served = join(base, "served");
    mkdirSync(served);
    server = await serveGit(served, { tokens: { "app.git": TOKEN } });
    git(served, "init", "-q", "--bare", "--initial-branch=main", "app.git");
    const checkout = join(base, "app-work");
    git(base, "clone", "-q", join(served, "app.git"), checkout);
    expect((await run(["init", checkout, "--title", "App"])).code).toBe(0);
    const configPath = join(checkout, "site/site.config.ts");
    writeFileSync(
      configPath,
      readFileSync(configPath, "utf8").replace(
        "defineSite({\n",
        `defineSite({
  demos: [
    {
      name: "hello",
      title: "Hello",
      domain: "hello.demo.example.com",
      dir: "demos/hello",
      build: "mkdir -p dist && cp index.html dist/ && env > dist/build-env.txt",
      outputs: "dist",
      test: "grep -q hello dist/index.html",
    },
  ],
`,
      ),
    );
    mkdirSync(join(checkout, "demos/hello"), { recursive: true });
    writeFileSync(join(checkout, "demos/hello/index.html"), "<p>hello from git</p>\n");
    git(checkout, "add", "-A");
    git(checkout, "commit", "-q", "-m", "app with a demo");
    git(checkout, "push", "-q", "origin", "HEAD:refs/heads/main");
    mkdirSync(join(base, "sites"));
    gitRegistry = join(base, "sites/sites.json");
    writeFileSync(
      gitRegistry,
      JSON.stringify({
        sites: [
          {
            name: "app",
            repo: `${server.baseUrl}/app.git`,
            tokenEnv: "SITES_TEST_TOKEN",
            demos: ["hello.demo.example.com"],
            sources: { root: ROOT_SOURCE },
          },
        ],
      }),
    );
    repos = join(base, "repos");
    gitOut = join(base, "out");
    gitWork = join(base, "demo-work");
  }, 120_000);
  afterAll(() => server?.close());

  it("refuses a git site whose clone `fetch` has not made, without a git request", async () => {
    const result = await runGitDemos(secrets);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("✗ app:");
    expect(result.stderr).toContain("site-generator fetch");
    expect(server.requests).toEqual([]);
    expect(existsSync(join(gitOut, "hello.demo.example.com"))).toBe(false);
  }, 300_000);

  it("runs the demos from the clone, reading no token and sending no request", async () => {
    const fetched = await run(["fetch", gitRegistry, "--repos", repos], {
      SITES_TEST_TOKEN: TOKEN,
    });
    expect(fetched.stderr).toBe("");
    expect(fetched.code).toBe(0);
    server.requests.length = 0;

    // The token set where it should not be: demos warns, and still never uses it.
    const result = await runGitDemos(secrets);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain("SITES_TEST_TOKEN is set");
    expect(result.stdout).toMatch(/✓ app\/hello: published/);
    expect(server.requests).toEqual([]);
    expect(readFileSync(join(gitOut, "hello.demo.example.com/index.html"), "utf8")).toBe(
      "<p>hello from git</p>\n",
    );
    const env = readFileSync(join(gitOut, "hello.demo.example.com/build-env.txt"), "utf8");
    expect(env).not.toContain(TOKEN);
    expect(env).not.toContain(PUBLISH_KEY);
  }, 300_000);
});
