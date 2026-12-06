import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { builtCss, fixtures, read } from "../test/support.ts";

const packages = new URL("../../", import.meta.url).pathname;
// The child processes are plain Node, not vitest's.
const env = () => ({ ...process.env, VITEST: undefined, VITEST_WORKER_ID: undefined });

function run(command: string, args: string[], cwd: string) {
  const r = spawnSync(command, args, { cwd, env: env(), encoding: "utf8" });
  if (r.status !== 0)
    throw new Error(`${command} ${args.join(" ")} failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

// statewalker-root#570: the kit as npm installs it, outside the workspace: no TypeScript under
// node_modules, no workspace links, the site folder elsewhere on disk.
describe("the kit installed from its packed tarballs", () => {
  let root: string;
  let sw: (...args: string[]) => string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "site-astro-packed-"));
    const tgz = join(root, "tgz");
    mkdirSync(tgz);
    for (const name of ["site-api-reference", "site-astro"])
      run("pnpm", ["pack", "--pack-destination", tgz], join(packages, name));
    const tarball = (name: string) => {
      const file = readdirSync(tgz).find((f) => f.startsWith(`statewalker-${name}-`));
      if (!file) throw new Error(`no tarball for ${name}`);
      return `file:${join(tgz, file)}`;
    };
    const app = join(root, "app");
    mkdirSync(app);
    writeFileSync(
      join(app, "package.json"),
      JSON.stringify({
        name: "packed-app",
        private: true,
        type: "module",
        dependencies: { "@statewalker/site-astro": tarball("site-astro") },
        // The workspace version it depends on is not on npm yet: the packed one stands in.
        overrides: { "@statewalker/site-api-reference": tarball("site-api-reference") },
      }),
    );
    run("npm", ["install", "--no-audit", "--no-fund"], app);
    sw = (...args) => run(join(app, "node_modules", ".bin", "sw-site"), args, app);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const copy = (name: string) => {
    const dir = join(root, "sites", name);
    cpSync(join(fixtures, name), dir, { recursive: true });
    return dir;
  };

  it("builds a site under the base design", () => {
    const site = copy("basic");
    sw("build", site);
    const html = read(join(site, "dist", "index.html"));
    expect(html).toContain('data-slot="button"');
    expect(builtCss(join(site, "dist"))).toMatch(/--sl-color-accent:\s*var\(--primary\)/);
    expect(existsSync(join(site, "dist", "_headers"))).toBe(true);
  });

  it("runs a generator that imports the kit's API reference, site-api-reference built", () => {
    const repo = copy("repo");
    sw("build", join(repo, "site"));
    const api = join(repo, "site", "dist", "api", "shapes");
    expect(existsSync(api)).toBe(true);
  });

  // statewalker-root#571: CI runs the kit from the caller's checkout, which installs no React,
  // with `--out` outside it. Astro then puts its server bundle in `<cwd>/.astro/`, where it
  // found no React; the kit builds from its own folder and leaves the caller's alone.
  it("builds from a folder that holds no packages, writing outside it", () => {
    const site = copy("basic");
    const cwd = join(root, "caller");
    mkdirSync(cwd);
    const out = join(root, "out-elsewhere");
    run(join(root, "app", "node_modules", ".bin", "sw-site"), ["build", site, "--out", out], cwd);
    expect(read(join(out, "index.html"))).toContain('data-slot="button"');
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("builds a design whose components import Starlight's, from outside the kit", () => {
    const site = copy("basic");
    const design = copy("designs/framed");
    sw("build", site, "--design", design);
    expect(read(join(site, "dist", "index.html"))).toContain('class="framed-footer"');
  });

  it("loads a site's design that imports the kit", () => {
    const site = copy("standard");
    // Outside the kit's folder: `@statewalker/site-astro` is found only through the kit.
    const design = copy("designs/rose");
    sw("build", site, "--design", design);
    expect(builtCss(join(site, "dist"))).toMatch(/12\.422/);
  });
});
