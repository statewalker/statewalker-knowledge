#!/usr/bin/env node
/**
 * site-checks: the checks of a project site, for project CI (`pnpm dlx`) and the central build.
 *
 *   site-checks [static] [dir]     static checks of the project that holds (or is) `dir`/site
 *   site-checks runtime <dir>      runtime checks of the built site in `dir` (it has build.json)
 *   site-checks install-browser    installs the Chromium the runtime checks drive (Playwright's)
 *
 * With no subcommand, a `dir` holding `build.json` gets the runtime checks, any other the static
 * ones. Runtime options: --statistics-host <host> (repeatable), --page <slug> (repeatable).
 * Exits 1 when a check fails, 2 on a usage error.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Problem } from "./index.ts";
import { checkProject } from "./node/index.ts";

const USAGE =
  "usage: site-checks [static] [dir] | site-checks runtime <built-site-dir> " +
  "[--statistics-host host]... [--page slug]... | site-checks install-browser";

function usage(message?: string): never {
  if (message) console.error(message);
  console.error(USAGE);
  process.exit(2);
}

let parsed: ReturnType<typeof parse>;
function parse() {
  return parseArgs({
    allowPositionals: true,
    options: {
      "statistics-host": { type: "string", multiple: true },
      page: { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
    },
  });
}
try {
  parsed = parse();
} catch (e) {
  usage((e as Error).message);
}
const { positionals, values } = parsed;
if (values.help) {
  console.log(USAGE);
  process.exit(0);
}
if (positionals[0] === "install-browser") {
  // The Chromium build that this package's Playwright drives, installed by that Playwright.
  const cli = join(
    dirname(createRequire(import.meta.url).resolve("playwright/package.json")),
    "cli.js",
  );
  const { status } = spawnSync(process.execPath, [cli, "install", "chromium"], {
    stdio: "inherit",
  });
  process.exit(status ?? 1);
}
const explicit = positionals[0] === "static" || positionals[0] === "runtime";
const command = explicit ? positionals[0] : undefined;
const dirArg = explicit ? positionals[1] : positionals[0];
if (positionals.length > (command ? 2 : 1)) usage();
const dir = resolve(dirArg ?? ".");
if (!existsSync(dir)) usage(`no such folder: ${dir}`);
const mode = command ?? (existsSync(join(dir, "build.json")) ? "runtime" : "static");

const report = (problems: Problem[]) => {
  for (const p of problems) console.error(`✗ ${p.page}: ${p.message}`);
};
const t0 = Date.now();
const seconds = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;

if (mode === "static") {
  const { pages, problems } = await checkProject(dir);
  report(problems);
  console.log(
    `${problems.length ? "✗" : "✓"} static checks: ${pages} pages, ${problems.length} problems, ${seconds()}`,
  );
  process.exit(problems.length ? 1 : 0);
} else {
  const { checkBuiltSite, DEFAULT_STATISTICS_HOSTS } = await import("./runtime/index.ts");
  const { checks, problems } = await checkBuiltSite({
    dir,
    pages: values.page,
    statisticsHosts: [...DEFAULT_STATISTICS_HOSTS, ...(values["statistics-host"] ?? [])],
  });
  report(problems);
  console.log(
    `${problems.length ? "✗" : "✓"} runtime checks: ${checks.length} checks, ` +
      `${problems.length} failed, ${seconds()}`,
  );
  process.exit(problems.length ? 1 : 0);
}
