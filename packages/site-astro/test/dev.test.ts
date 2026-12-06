import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyFixture, fixtures, mainText } from "./support.ts";

const cli = new URL("../dist/cli.mjs", import.meta.url).pathname;

const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });

/** Polls `read` until `until` holds or the time is up; returns the last value. */
async function poll(read: () => Promise<string>, until: (s: string) => boolean, ms = 30_000) {
  let value = "";
  for (const end = Date.now() + ms; Date.now() < end; ) {
    value = await read().catch(() => "");
    if (until(value)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  return value;
}

// The CLI runs in a child process: Astro's dev server skips its own middleware under VITEST.
describe("sw-site dev", () => {
  it("serves the site and shows a Markdown edit without a restart", async () => {
    const site = copyFixture("basic");
    const port = await freePort();
    const env = { ...process.env, VITEST: undefined, VITEST_WORKER_ID: undefined };
    const child: ChildProcess = spawn(
      process.execPath,
      [cli, "dev", site.dir, "--port", String(port), "--host", "127.0.0.1"],
      { env, stdio: "ignore" },
    );
    try {
      const url = `http://127.0.0.1:${port}/guides/start/`;
      const page = async () => mainText(await (await fetch(url)).text());
      expect(await poll(page, (t) => t.includes("says hello"))).toContain(
        "The first guide says hello from the fixture.",
      );
      writeFileSync(
        join(site.dir, "content/guides/start.md"),
        "# Getting started\n\nAn edited guide, served live.\n",
      );
      expect(await poll(page, (t) => t.includes("served live"))).toContain(
        "An edited guide, served live.",
      );
    } finally {
      child.kill();
      site.done();
    }
  });

  it("serves the site's public files, new ones included, beside the generators' files", async () => {
    // Inside the package, so the fixture's generators resolve `@statewalker/site-astro`.
    const sites = new URL("../.test-sites/", import.meta.url).pathname;
    mkdirSync(sites, { recursive: true });
    const root = mkdtempSync(sites);
    cpSync(join(fixtures, "repo"), join(root, "repo"), { recursive: true });
    const siteDir = join(root, "repo", "site");
    mkdirSync(join(siteDir, "public"));
    writeFileSync(join(siteDir, "public", "first.txt"), "first\n");
    const port = await freePort();
    const env = { ...process.env, VITEST: undefined, VITEST_WORKER_ID: undefined };
    const child: ChildProcess = spawn(
      process.execPath,
      [cli, "dev", siteDir, "--port", String(port), "--host", "127.0.0.1"],
      { env, stdio: "ignore" },
    );
    const get = (path: string) => async () => {
      const r = await fetch(`http://127.0.0.1:${port}${path}`);
      return r.ok ? r.text() : `${r.status}`;
    };
    try {
      expect(await poll(get("/first.txt"), (t) => t === "first\n", 60_000)).toBe("first\n");
      expect(await poll(get("/examples.txt"), (t) => t.startsWith("served"))).toBe(
        "served as is\n",
      );
      writeFileSync(join(siteDir, "public", "added.txt"), "added while serving\n");
      expect(await poll(get("/added.txt"), (t) => t.startsWith("added"))).toBe(
        "added while serving\n",
      );
    } finally {
      child.kill();
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);
});
