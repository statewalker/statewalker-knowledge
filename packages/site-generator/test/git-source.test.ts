// Seam 3, sources: a repository read as a site source through a webrun-vcs bare clone kept in a
// FilesApi and fetched incrementally (`openGitSource`), against native `git http-backend`.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  fetchGitSource,
  GitCloneMissingError,
  openGitSource,
  readGitSource,
} from "../src/sources/git-source.ts";
import { type GitServer, git, serveGit } from "./git-server.ts";
import { readText } from "./read.ts";

let root: string;
let server: GitServer;

/** Commits `files` in the working copy `work` and pushes `branch` to its bare twin. */
function commit(work: string, files: Record<string, string>, branch = "trunk"): string {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(work, path, ".."), { recursive: true });
    writeFileSync(join(work, path), text);
  }
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", `update ${Object.keys(files).join(", ")}`);
  git(work, "push", "-q", "origin", `HEAD:refs/heads/${branch}`);
  return git(work, "rev-parse", "HEAD");
}

function repo(name: string): string {
  git(root, "init", "-q", "--bare", "--initial-branch=trunk", `${name}.git`);
  const work = join(root, `${name}-work`);
  git(root, "clone", "-q", `${name}.git`, work);
  git(work, "checkout", "-q", "-b", "trunk");
  return work;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "site-generator-git-"));
  server = await serveGit(root, { tokens: { "private.git": "s3cret" } });
});
afterAll(() => server.close());

describe("openGitSource", () => {
  it("reads the default branch, then fetches only what is new", async () => {
    const work = repo("lib");
    const first = commit(work, { "README.md": "one\n", "site/pages/index.md": "# One\n" });
    const store = new MemFilesApi();
    const url = `${server.baseUrl}/lib.git`;

    const a = await openGitSource({ url, store });
    expect(a.commit).toBe(first);
    expect(await readText(a.files, "/site/pages/index.md")).toBe("# One\n");

    const second = commit(work, { "site/pages/index.md": "# Two\n" });
    server.requests.length = 0;
    const b = await openGitSource({ url, store });
    expect(b.commit).toBe(second);
    expect(await readText(b.files, "/site/pages/index.md")).toBe("# Two\n");
    expect(await readText(b.files, "/README.md")).toBe("one\n");
    // The second fetch tells the server what the clone has: no full clone.
    const posts = server.requests.filter((r) => r.method === "POST");
    expect(posts.some((r) => r.body.includes(`have ${first}`))).toBe(true);
  });

  it("honours a ref: a branch or a tag", async () => {
    const work = repo("refs");
    commit(work, { "a.txt": "trunk\n" });
    const docs = commit(work, { "a.txt": "docs\n" }, "docs");
    git(work, "tag", "v1", docs);
    git(work, "push", "-q", "origin", "v1");
    const url = `${server.baseUrl}/refs.git`;
    const branch = await openGitSource({ url, ref: "docs", store: new MemFilesApi() });
    expect(branch.commit).toBe(docs);
    expect(await readText(branch.files, "/a.txt")).toBe("docs\n");
    const tag = await openGitSource({ url, ref: "v1", store: new MemFilesApi() });
    expect(tag.commit).toBe(docs);
    await expect(openGitSource({ url, ref: "nope", store: new MemFilesApi() })).rejects.toThrow(
      /ref nope not found/,
    );
  });

  it("sends a token to a private remote", async () => {
    const work = repo("private");
    const head = commit(work, { "secret.md": "hidden\n" });
    const url = `${server.baseUrl}/private.git`;
    await expect(openGitSource({ url, store: new MemFilesApi() })).rejects.toThrow();
    const s = await openGitSource({ url, store: new MemFilesApi(), token: "s3cret" });
    expect(s.commit).toBe(head);
    expect(await readText(s.files, "/secret.md")).toBe("hidden\n");
  });
});

describe("fetchGitSource and readGitSource", () => {
  it("reads what was fetched without the network, and refuses what was not", async () => {
    const work = repo("split");
    const head = commit(work, { "a.txt": "one\n" });
    const url = `${server.baseUrl}/split.git`;
    const store = new MemFilesApi();
    await expect(readGitSource({ url, store })).rejects.toThrow(GitCloneMissingError);

    expect((await fetchGitSource({ url, store })).commit).toBe(head);
    const before = server.requests.length;
    const read = await readGitSource({ url, store });
    expect(read.commit).toBe(head);
    expect(await readText(read.files, "/a.txt")).toBe("one\n");
    expect(server.requests.length).toBe(before);
    await expect(readGitSource({ url, ref: "docs", store })).rejects.toThrow(/no ref docs/);
  });
});

// The one live clone (Seam 3: "in the generator's CI, one live clone of a public GitHub
// repository"). SITE_GENERATOR_OFFLINE=1 skips it on a machine without network.
describe.skipIf(process.env.SITE_GENERATOR_OFFLINE === "1")("openGitSource, live", () => {
  it("clones a public GitHub repository", async () => {
    const s = await openGitSource({
      url: "https://github.com/octocat/Hello-World.git",
      store: new MemFilesApi(),
    });
    expect(s.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(await readText(s.files, "/README")).toContain("Hello World");
  });
});
