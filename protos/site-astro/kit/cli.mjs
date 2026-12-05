#!/usr/bin/env node
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// sw-site <dev|build|preview> <site folder> [--design <name>]
import { build, dev, preview } from "astro";

const [cmd = "dev", dir = ".", ...rest] = process.argv.slice(2);
process.env.SITE_DIR = resolve(dir);
const d = rest.indexOf("--design");
if (d >= 0) process.env.SITE_DESIGN = rest[d + 1];
const root = dirname(fileURLToPath(import.meta.url));
const run = { dev, build, preview }[cmd];
if (!run) {
  console.error(`unknown command ${cmd}`);
  process.exit(2);
}
await run({ root });
