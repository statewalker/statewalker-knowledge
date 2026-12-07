#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CheckError, checkSite } from "./check/index.ts";
import { buildSite, devSite, previewSite, SiteConfigError } from "./index.ts";

const USAGE = `Usage: sw-site <dev|build|check|preview> [site folder] [options]

  --design <path|base>  the design to use (default: site.json "design", else <site>/design, else base)
  --out <dir>           where build writes (default <site>/dist)
  --port <n>            dev and preview port
  --host [addr]         listen on all addresses, or the one given
  --preview             build and check: a preview build, noindex and without statistics

check: builds, then opens every page in Chromium; exits 1 on any problem.
  --no-build            check what --out already holds
  --no-a11y             skip the accessibility and phone-width checks
  --report <file>       write the report as JSON
  --timeout <ms>        how long a page may take to run its cells (default 30000)
  --concurrency <n>     pages checked at once (default: two per core, at least 4)
`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    design: { type: "string" },
    out: { type: "string" },
    port: { type: "string" },
    host: { type: "string" },
    help: { type: "boolean", short: "h" },
    build: { type: "boolean", default: true },
    a11y: { type: "boolean", default: true },
    report: { type: "string" },
    timeout: { type: "string" },
    concurrency: { type: "string" },
    preview: { type: "boolean" },
  },
  allowNegative: true,
});
const [command, siteDir = "."] = positionals;
const run = { build: buildSite, dev: devSite, preview: previewSite, check }[command ?? ""];

async function check(options: {
  siteDir: string;
  design?: string;
  outDir?: string;
  preview?: boolean;
}) {
  const report = await checkSite({
    ...options,
    build: values.build,
    a11y: values.a11y,
    timeout: values.timeout ? Number(values.timeout) : undefined,
    concurrency: values.concurrency ? Number(values.concurrency) : undefined,
  });
  if (values.report) writeFileSync(values.report, `${JSON.stringify(report, null, 2)}\n`);
  for (const p of report.problems) console.log(`${p.page || "(site)"} ${p.kind}: ${p.message}`);
  console.log(
    `sw-site check: ${report.pages.length} pages, ${report.problems.length} problem${report.problems.length === 1 ? "" : "s"}`,
  );
  if (!report.ok) process.exitCode = 1;
}
if (values.help || !run) {
  (values.help ? console.log : console.error)(USAGE);
  process.exit(values.help ? 0 : 2);
}
try {
  await run({
    siteDir,
    design: values.design,
    outDir: values.out,
    port: values.port ? Number(values.port) : undefined,
    host: values.host === "" ? true : values.host,
    preview: values.preview,
  });
} catch (error) {
  if (error instanceof SiteConfigError) {
    console.error(`sw-site: invalid ${error.message}`);
    process.exit(1);
  }
  if (error instanceof CheckError) {
    console.error(`sw-site check: ${error.message}`);
    process.exit(1);
  }
  throw error;
}
