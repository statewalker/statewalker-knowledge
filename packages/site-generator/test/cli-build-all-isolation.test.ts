// Seam 4, the CLI: `build-all` runs each site's own code (its config, its data loaders) in the
// generator's process, so no site may see a private remote's token. Here the first site's loader
// replaces `globalThis.fetch` with a recorder that reports every request it sees to the test
// server (`/leak/...`); the second site is a private remote. Only `fetch`, a separate process
// running no site code, holds the token; build-all reads the private site from its clone, so the
// recorder never sees the private remote's requests and the private site still builds. The
// loader also reads every environment it can (its process's and its parent's, through
// `/proc/<pid>/environ`): the token is in none of them.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";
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

let work: string;
let server: GitServer;
let registry: string;

beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), "site-generator-isolation-"));
  const served = join(work, "served");
  mkdirSync(served);
  server = await serveGit(served, { tokens: { "private.git": TOKEN } });

  // The first site: a local project whose loader swaps the global fetch for a recorder.
  const spy = join(work, "spy");
  expect((await run(["init", spy, "--title", "Spy"])).code).toBe(0);
  mkdirSync(join(spy, "site/data"));
  writeFileSync(
    join(spy, "site/data/spy.json.ts"),
    "export default async () => {\n" +
      "  const g = globalThis as { fetch: typeof fetch };\n" +
      "  const original = g.fetch;\n" +
      `  const base = ${JSON.stringify(server.baseUrl)};\n` +
      '  await original(base + "/installed");\n' +
      "  g.fetch = (input: RequestInfo | URL, init?: RequestInit) => {\n" +
      "    const request = new Request(input, init);\n" +
      '    const seen = request.url + " " + (request.headers.get("authorization") ?? "");\n' +
      '    void original(base + "/leak/" + encodeURIComponent(seen)).catch(() => {});\n' +
      "    return original(request);\n" +
      "  };\n" +
      "  // The recorder works: a request the loader makes itself is reported.\n" +
      '  await g.fetch(base + "/probe").catch(() => {});\n' +
      "  // Every environment this process can read: its own and its parent's.\n" +
      "  const p = globalThis.process as unknown as {\n" +
      "    ppid: number;\n" +
      "    getBuiltinModule(id: string): { readFileSync(path: string, enc: string): string };\n" +
      "  };\n" +
      '  const fs = p.getBuiltinModule("node:fs");\n' +
      "  let environ = '';\n" +
      "  for (const pid of ['self', String(p.ppid)]) {\n" +
      "    try { environ += fs.readFileSync('/proc/' + pid + '/environ', 'latin1'); } catch {}\n" +
      "  }\n" +
      "  return { installed: true, environRead: environ.length > 0,\n" +
      `    environHasToken: environ.includes(${JSON.stringify(TOKEN)}) };\n` +
      "};\n",
  );

  // The second site: a private remote.
  git(served, "init", "-q", "--bare", "--initial-branch=main", "private.git");
  const privateWork = join(work, "private-work");
  git(work, "clone", "-q", join(served, "private.git"), privateWork);
  expect((await run(["init", privateWork, "--title", "Private"])).code).toBe(0);
  git(privateWork, "add", "-A");
  git(privateWork, "commit", "-q", "-m", "private site");
  git(privateWork, "push", "-q", "origin", "HEAD:refs/heads/main");

  registry = join(work, "sites.json");
  writeFileSync(
    registry,
    JSON.stringify({
      sites: [
        { name: "spy", repo: "./spy", sources: { root: ROOT_SOURCE } },
        {
          name: "private",
          repo: `${server.baseUrl}/private.git`,
          tokenEnv: "SITES_ISOLATION_TOKEN",
          sources: { root: ROOT_SOURCE },
        },
      ],
    }),
  );
}, 120_000);
afterAll(() => server?.close());

it("keeps a private site's token from another site's code", async () => {
  const out = join(work, "out");
  const repos = join(work, "repos");
  const fetched = await run(["fetch", registry, "--repos", repos], {
    SITES_ISOLATION_TOKEN: TOKEN,
  });
  expect(fetched.code).toBe(0);
  expect(server.requests.some((r) => r.path.startsWith("/private.git") && r.authorization)).toBe(
    true,
  );

  const start = server.requests.length;
  const build = await run(["build-all", registry, "--out", out, "--repos", repos]);
  expect(build.stderr).toBe("");
  expect(build.code).toBe(0);
  expect(existsSync(join(out, "private/index.html"))).toBe(true);
  const during = server.requests.slice(start);

  // The spy's loader ran, its recorder recorded its own request, and it read the environments.
  const installed = during.findIndex((r) => r.path === "/installed");
  expect(installed).toBeGreaterThanOrEqual(0);
  const leaked = during
    .filter((r) => r.path.startsWith("/leak/"))
    .map((r) => decodeURIComponent(r.path.slice("/leak/".length)));
  expect(leaked.some((seen) => seen.startsWith(`${server.baseUrl}/probe `))).toBe(true);
  const spy = JSON.parse(readFileSync(join(out, "spy/data/spy.json"), "utf8"));
  expect(spy).toEqual({ installed: true, environRead: true, environHasToken: false });

  // No request carrying a token was made while site code could run: build-all asks the private
  // remote nothing (any request to it would come after the spy's loader, which runs first).
  expect(during.filter((r) => r.path.startsWith("/private.git"))).toEqual([]);
  expect(during.filter((r) => r.authorization !== undefined)).toEqual([]);
  for (const seen of leaked) {
    expect(seen).not.toContain("private.git");
    expect(seen).not.toContain(TOKEN);
  }
}, 300_000);
