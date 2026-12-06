#!/usr/bin/env node
import { parseArgs } from "node:util";
import { buildSite, devSite, previewSite, SiteConfigError } from "./index.ts";

const USAGE = `Usage: sw-site <dev|build|preview> [site folder] [options]

  --design <path|base>  the design to use (default: site.json "design", else <site>/design, else base)
  --out <dir>           where build writes (default <site>/dist)
  --port <n>            dev and preview port
  --host [addr]         listen on all addresses, or the one given
`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    design: { type: "string" },
    out: { type: "string" },
    port: { type: "string" },
    host: { type: "string" },
    help: { type: "boolean", short: "h" },
  },
});
const [command, siteDir = "."] = positionals;
const run = { build: buildSite, dev: devSite, preview: previewSite }[command ?? ""];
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
  });
} catch (error) {
  if (error instanceof SiteConfigError) {
    console.error(`sw-site: invalid ${error.message}`);
    process.exit(1);
  }
  throw error;
}
