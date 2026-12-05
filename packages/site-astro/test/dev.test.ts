import { type ChildProcess, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyFixture, mainText } from "./support.ts";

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
});
