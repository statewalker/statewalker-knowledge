// The one site shell: any site folder (site.json + Markdown) with any design.
//   SITE_DIR=<site folder>  SITE_DESIGN=<design name, default site.json "design">

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import starlight from "@astrojs/starlight";
import { observableCells } from "@statewalker/observable-cells";
import { contentConfig, contentPlugin } from "@statewalker/site-base";
import { defineConfig } from "astro/config";

const siteDir = resolve(process.env.SITE_DIR ?? ".");
const site = JSON.parse(readFileSync(join(siteDir, "site.json"), "utf8"));
// The repository the site documents, relative to the site folder (e.g. a `repo` link to the checkout).
if (site.repoRoot) site.repoRoot = realpathSync(resolve(siteDir, site.repoRoot));
const designName = process.env.SITE_DESIGN ?? site.design ?? "classic";
// Generated pages (site.json "generators"): each module writes Markdown into the generated
// content folder, data next to it, and files to serve into its public folder. Re-run on every start.
const genDir = join(siteDir, ".cache", "generated");
rmSync(genDir, { recursive: true, force: true });
const generatedNav = {};
for (const g of site.generators ?? []) {
  const { default: generate } = await import(pathToFileURL(resolve(siteDir, g)).href);
  const t0 = performance.now();
  const out = await generate({
    siteDir,
    repoRoot: site.repoRoot,
    contentDir: join(genDir, "content"),
    dataDir: join(genDir, "data"),
    publicDir: join(genDir, "public"),
  });
  Object.assign(generatedNav, out?.nav ?? {});
  console.log(
    `[generators] ${g}: ${out?.pages ?? "?"} pages in ${Math.round(performance.now() - t0)} ms`,
  );
}
// `{ "generated": "<key>" }` in the nav takes the entries a generator returned under that key.
const expandNav = (items) =>
  items.flatMap((n) =>
    "generated" in n
      ? (generatedNav[n.generated] ?? [])
      : "items" in n
        ? [{ ...n, items: expandNav(n.items) }]
        : [n],
  );
site.nav = expandNav(site.nav);

// One public folder: the site's own files, then what the generators serve.
const publicDir = join(siteDir, ".cache", "public");
rmSync(publicDir, { recursive: true, force: true });
mkdirSync(publicDir, { recursive: true });
for (const dir of [join(siteDir, "public"), join(genDir, "public")])
  if (existsSync(dir))
    for (const name of readdirSync(dir))
      if (!existsSync(join(publicDir, name))) symlinkSync(join(dir, name), join(publicDir, name));

const { default: design } = await import(`@statewalker/design-${designName}`);

export default defineConfig({
  publicDir,
  site: site.url,
  outDir: join(siteDir, "dist", designName),
  // Rendered Markdown is cached with the design's code theme in it: one cache per design.
  cacheDir: join(siteDir, ".cache", `astro-${designName}`),
  // Old URLs keep working; wildcard redirects need a server and are left to the host.
  redirects: Object.fromEntries(
    Object.entries(site.redirects ?? {}).filter(
      ([from]) => !from.includes("*") && !(from.endsWith("/") && from.length > 1),
    ),
  ),
  vite: {
    server: {
      fs: {
        allow: [
          siteDir,
          resolve(import.meta.dirname, ".."),
          ...(site.repoRoot ? [site.repoRoot] : []),
        ],
      },
    },
    // Cells may start Workers that are ES modules with top-level await (cellb's runners).
    worker: { format: "es" },
    optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
    resolve: {
      alias: Object.entries(site.aliases ?? {}).map(([find, to]) => ({
        find,
        replacement: resolve(siteDir, to),
      })),
    },
  },
  integrations: [
    starlight({
      ...contentConfig(site),
      // Starlight's Markdown transforms (asides, heading anchors) only run inside these folders.
      markdown: {
        processedDirs: [
          join(siteDir, "content"),
          join(genDir, "content"),
          ...(site.repoRoot ? [site.repoRoot] : []),
        ],
      },
      plugins: [contentPlugin(site), design()],
    }),
    observableCells({
      siteDir,
      cellsDir: join(siteDir, ".cache", "cells"),
      cacheKey: `${siteDir}|${designName}`,
    }),
  ],
});
