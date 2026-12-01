// The demos runner must keep a demo inside its own checkout: an `outputs` folder that is itself a
// symbolic link (or reached through one) is refused, never published as a link to a host folder;
// and a command whose spawn fails (its `dir` gone) fails that demo without crashing the run.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runDemos } from "@statewalker/site-generator-demos";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, it } from "vitest";

function setup(build: string, outputs = "dist") {
  const work = mkdtempSync(join(tmpdir(), "run-demos-safety-"));
  const host = join(work, "host-secret");
  mkdirSync(host);
  writeFileSync(join(host, "secret.txt"), "host file");
  const project = new MemFilesApi({ initialFiles: { "/demos/a/index.html": "hello" } });
  const out = join(work, "out");
  const run = () =>
    runDemos({
      site: "lib",
      project,
      demos: [
        {
          name: "a",
          domain: "a.demo.example.com",
          dir: "demos/a",
          build: build.replaceAll("$HOST", host),
          outputs,
          test: "true",
        },
      ],
      allowedDomains: ["a.demo.example.com"],
      outDir: out,
      workDir: join(work, "work"),
    });
  return { run, target: join(out, "a.demo.example.com") };
}

it("refuses outputs that are a symbolic link to a host folder", async () => {
  const { run, target } = setup("ln -s $HOST dist");
  const { results } = await run();
  expect(results[0]).toMatchObject({ outcome: "failed" });
  expect(results[0]?.error).toMatch(/symbolic link/);
  expect(existsSync(target)).toBe(false);
});

it("refuses outputs reached through a symbolic link in their path", async () => {
  const { run, target } = setup("ln -s $HOST a", "a");
  const nested = setup("mkdir real && ln -s $HOST real/x && ln -s real b", "b/x");
  for (const { results } of [await run(), await nested.run()]) {
    expect(results[0]).toMatchObject({ outcome: "failed" });
    expect(results[0]?.error).toMatch(/symbolic link/);
  }
  expect(existsSync(target)).toBe(false);
  expect(existsSync(nested.target)).toBe(false);
});

it("still publishes plain outputs as a folder", async () => {
  const { run, target } = setup("mkdir -p dist && cp index.html dist/");
  const { results } = await run();
  expect(results[0]).toMatchObject({ outcome: "published" });
  expect(lstatSync(target).isDirectory()).toBe(true);
  expect(readFileSync(join(target, "index.html"), "utf8")).toBe("hello");
});

it("fails a demo whose command cannot start, without crashing the run", async () => {
  // `install` removes the demo's own folder, so the `build` spawn fails on its cwd.
  const work = mkdtempSync(join(tmpdir(), "run-demos-spawn-"));
  const project = new MemFilesApi({ initialFiles: { "/demos/a/index.html": "hello" } });
  const { results } = await runDemos({
    site: "lib",
    project,
    demos: [
      {
        name: "a",
        domain: "a.demo.example.com",
        dir: "demos/a",
        install: 'rm -rf "$PWD"',
        build: "true",
        outputs: "dist",
        test: "true",
      },
    ],
    allowedDomains: ["a.demo.example.com"],
    outDir: join(work, "out"),
    workDir: join(work, "work"),
  });
  expect(results[0]).toMatchObject({ outcome: "failed" });
  expect(results[0]?.error).toMatch(/build failed \(exit 127\)/);
  expect(existsSync(join(work, "out", "_status", "lib.json"))).toBe(true);
});
