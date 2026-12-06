import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyFixture } from "./support.ts";

const cli = new URL("../dist/cli.mjs", import.meta.url).pathname;
const run = (...args: string[]) =>
  spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env: { ...process.env, VITEST: undefined },
  });

describe("sw-site", () => {
  it("prints its usage and exits 2 without a command", () => {
    const r = run();
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("Usage: sw-site <dev|build|check|preview>");
  });

  it("exits 1 naming the field of an invalid site.json", () => {
    const site = copyFixture("basic");
    try {
      writeFileSync(join(site.dir, "site.json"), JSON.stringify({ title: "", nav: [] }));
      const r = run("build", site.dir);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/site\.json:\n\s+title: /);
    } finally {
      site.done();
    }
  });
});
