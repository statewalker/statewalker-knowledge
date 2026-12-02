// The demos runner: for each demo a site declares, check the project out to disk, run its
// install, build and test in a clean environment, and publish its outputs to `<out>/<domain>/`
// only when the test passes. A failing demo keeps its last passing output; a demo whose paths did
// not change since its last run is skipped (unless forced). The status file records each verdict.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import type { FilesApi } from "@statewalker/webrun-files";
import { type DemoDeclaration, parseDemos } from "./declarations.ts";
import { demoEnvironment } from "./environment.ts";
import {
  type DemoStatusEntry,
  type DemoStatusFile,
  parseDemoStatus,
  statusPath,
} from "./status.ts";

export interface RunDemosOptions {
  /** The site's name: the status file is `<outDir>/_status/<site>.json`. */
  site: string;
  /** The project (the folder that holds `site/`), at the commit being built. */
  project: FilesApi;
  /** That commit, recorded in the status file. */
  commit?: string;
  /** The config's `demos` value, checked here. */
  demos: unknown;
  /** The origins the site may publish demos at (its `sites.json` entry's `demos`). */
  allowedDomains: string[];
  /** Where each demo's folder (`<domain>/`) and the status files are kept between runs. */
  outDir: string;
  /** Checkouts, logs and the commands' home folder. */
  workDir: string;
  /** Run every demo, changed or not (the weekly and on-demand runs). */
  force?: boolean;
  /** The `PATH` the commands get. Default: the runner's. */
  path?: string;
  /** Per command. Default: 20 minutes. */
  timeoutMs?: number;
  log?: (message: string) => void;
}

export interface DemoRunResult {
  name: string;
  domain: string;
  outcome: "published" | "failed" | "skipped";
  error?: string;
  /** The command output of a run, for a failure's report. */
  logFile?: string;
}

export interface RunDemosResult {
  results: DemoRunResult[];
  status: DemoStatusFile;
}

/** Folders never copied into a checkout nor hashed: installs and git data. */
const SKIPPED_DIRS = new Set(["node_modules", ".git"]);

async function* walk(files: FilesApi, dir: string): AsyncGenerator<string> {
  const entries: { path: string; kind: string; name: string }[] = [];
  for await (const info of files.list(dir)) entries.push(info);
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const info of entries) {
    if (info.kind === "directory") {
      if (!SKIPPED_DIRS.has(info.name)) yield* walk(files, info.path);
    } else yield info.path;
  }
}

async function readBytes(files: FilesApi, path: string): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for await (const chunk of files.read(path)) parts.push(chunk);
  return Buffer.concat(parts);
}

/** The demo's declaration and every file under its paths, hashed. */
async function inputsHash(project: FilesApi, demo: DemoDeclaration): Promise<string> {
  const hash = createHash("sha256");
  hash.update(JSON.stringify(demo));
  const paths = [...(demo.paths ?? [demo.dir ?? "."])].sort();
  for (const path of paths) {
    const at = path === "." ? "/" : `/${path}`;
    const stats = await project.stats(at);
    if (!stats) {
      hash.update(`\0missing ${path}`);
    } else if (stats.kind === "file") {
      hash.update(`\0${at}\0`).update(await readBytes(project, at));
    } else {
      for await (const file of walk(project, at))
        hash.update(`\0${file}\0`).update(await readBytes(project, file));
    }
  }
  return hash.digest("hex");
}

async function checkout(project: FilesApi, dir: string): Promise<void> {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for await (const file of walk(project, "/")) {
    const target = join(dir, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, await readBytes(project, file));
  }
}

/** Runs `command` through `sh -c` with exactly `env`, appending its output to `logFile`. */
function runCommand(o: {
  command: string;
  cwd: string;
  env: Record<string, string>;
  logFile: string;
  timeoutMs: number;
}): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  writeFileSync(o.logFile, `$ ${o.command}\n`, { flag: "a" });
  const fd = openSync(o.logFile, "a");
  return new Promise((resolve) => {
    const child = spawn("/bin/sh", ["-c", o.command], {
      cwd: o.cwd,
      env: o.env,
      stdio: ["ignore", fd, fd],
      timeout: o.timeoutMs,
    });
    // A spawn that fails emits `error` and then `close`: settle (and close the log) once.
    let settled = false;
    const done = (code: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      closeSync(fd);
      resolve({ code, signal });
    };
    child.on("error", () => done(127, null));
    child.on("close", done);
  });
}

/** The first symbolic link under `dir`: outputs must not point outside themselves. */
function findLink(dir: string): string | undefined {
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isSymbolicLink()) return join(entry.parentPath, entry.name);
  }
  return undefined;
}

function headersFile(headers: Record<string, string>): string {
  return `/*\n${Object.entries(headers)
    .map(([k, v]) => `  ${k}: ${v}\n`)
    .join("")}`;
}

export async function runDemos(o: RunDemosOptions): Promise<RunDemosResult> {
  const log = o.log ?? (() => {});
  const demos = parseDemos(o.demos);
  const file = join(o.outDir, statusPath(o.site));
  const previous = parseDemoStatus(existsSync(file) ? readFileSync(file, "utf8") : undefined);
  const siteWork = join(o.workDir, o.site);
  const home = join(o.workDir, "home");
  const tmp = join(o.workDir, "tmp");
  for (const dir of [o.outDir, siteWork, home, tmp]) mkdirSync(dir, { recursive: true });

  const status: DemoStatusFile = { site: o.site, updatedAt: new Date().toISOString(), demos: {} };
  const results: DemoRunResult[] = [];
  for (const demo of demos) {
    const before = previous?.demos[demo.name];
    const inputs = await inputsHash(o.project, demo);
    const entry: DemoStatusEntry = {
      domain: demo.domain,
      title: demo.title ?? demo.name,
      description: demo.description,
      status: "failing",
      inputs,
      commit: o.commit,
      checkedAt: new Date().toISOString(),
      // What the domain's folder holds stays recorded until a passing run replaces it.
      published: before?.domain === demo.domain ? before.published : undefined,
    };
    status.demos[demo.name] = entry;
    const fail = (error: string, logFile?: string) => {
      entry.status = "failing";
      entry.error = error;
      results.push({ name: demo.name, domain: demo.domain, outcome: "failed", error, logFile });
    };

    if (!o.allowedDomains.includes(demo.domain)) {
      // The site no longer claims this domain: its last build there is not the site's to list.
      entry.published = undefined;
      fail(`${demo.domain} is not one of the site's demo domains in sites.json`);
      continue;
    }
    if (!o.force && before && before.inputs === inputs && before.domain === demo.domain) {
      status.demos[demo.name] = before;
      results.push({ name: demo.name, domain: demo.domain, outcome: "skipped" });
      continue;
    }

    const work = join(siteWork, demo.name);
    const root = join(work, "checkout");
    const logFile = join(work, "run.log");
    log(`${demo.name}: checkout`);
    await checkout(o.project, root);
    writeFileSync(logFile, "");
    const cwd = join(root, demo.dir ?? ".");
    if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
      fail(`dir ${demo.dir} is not a folder`, logFile);
      continue;
    }
    const env = demoEnvironment({
      path: o.path ?? process.env.PATH ?? "/usr/bin:/bin",
      home,
      tmp,
      declared: demo.env,
    });
    let failed: string | undefined;
    for (const step of ["install", "build", "test"] as const) {
      const command = demo[step];
      if (command === undefined) continue;
      log(`${demo.name}: ${step}`);
      const { code, signal } = await runCommand({
        command,
        cwd,
        env,
        logFile,
        timeoutMs: o.timeoutMs ?? 20 * 60_000,
      });
      if (code !== 0) {
        failed = `${step} failed (${signal ? `signal ${signal}` : `exit ${code}`})`;
        break;
      }
    }
    if (failed) {
      fail(failed, logFile);
      continue;
    }
    const outputs = join(cwd, demo.outputs);
    if (!existsSync(outputs) || !statSync(outputs).isDirectory()) {
      fail(`outputs ${demo.outputs} is not a folder after the build`, logFile);
      continue;
    }
    // The folder itself, or a folder on its way from the checkout, may be a link out of it.
    if (realpathSync(outputs) !== join(realpathSync(root), relative(root, outputs))) {
      fail(`outputs ${demo.outputs} is or passes through a symbolic link`, logFile);
      continue;
    }
    const link = findLink(outputs);
    if (link) {
      fail(`outputs hold a symbolic link: ${link.slice(outputs.length + 1)}`, logFile);
      continue;
    }
    // Published whole or not at all: the new folder is assembled beside the old one.
    const target = join(o.outDir, demo.domain);
    const next = join(o.outDir, `.${demo.domain}.next`);
    rmSync(next, { recursive: true, force: true });
    cpSync(outputs, next, { recursive: true, verbatimSymlinks: true });
    if (demo.headers && Object.keys(demo.headers).length)
      writeFileSync(join(next, "_headers"), headersFile(demo.headers));
    rmSync(target, { recursive: true, force: true });
    renameSync(next, target);
    entry.status = "passing";
    entry.published = { inputs, commit: o.commit, at: entry.checkedAt };
    results.push({ name: demo.name, domain: demo.domain, outcome: "published", logFile });
  }

  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(status, null, 2)}\n`);
  return { results, status };
}
