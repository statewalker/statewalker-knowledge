import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isSatteriProcessor } from "@astrojs/markdown-satteri";
import type { AstroIntegration } from "astro";
import { satteriCells } from "./satteri.ts";
import { cellsVitePlugin } from "./vite.ts";

export { isCellFence, PageCells } from "./compile.ts";
export { pageName } from "./satteri.ts";
export { scanExpression, splitExpressions } from "./scan.ts";
export { esmShPackage } from "./vite.ts";

export interface CellsIntegrationOptions {
  siteDir: string;
  /** The kit's folder: its packages back the cells' bare imports. */
  kitDir: string;
  /** The site's cache folder for this design. */
  cacheDir: string;
  /** The browser runtime the pages' modules import. */
  clientPath: string;
  /** Shown cells keep their code in their placeholders, for a blog's RSS feed. */
  sources?: boolean;
  /** The repository: a fence's `src="<path>"` names a file in it. */
  repoRoot?: string;
}

/**
 * Observable cells in the site's Markdown: compiled while Markdown renders, bundled by Vite.
 * Rendered Markdown is cached (Astro's content store) and names its page's module, so when the
 * modules are gone the store is dropped too, or cached pages would name modules never written.
 */
export function observableCells(options: CellsIntegrationOptions): AstroIntegration {
  const cellsDir = join(options.cacheDir, "cells");
  return {
    name: "@statewalker/site-astro/cells",
    hooks: {
      "astro:config:setup"({ config, updateConfig, logger }) {
        if (!existsSync(cellsDir)) {
          for (const dir of [new URL(".astro/", config.root), config.cacheDir])
            rmSync(new URL("data-store.json", dir), { force: true });
          mkdirSync(cellsDir, { recursive: true });
        }
        const processor = config.markdown.processor;
        if (isSatteriProcessor(processor))
          processor.options.mdastPlugins.push(
            satteriCells({
              siteDir: options.siteDir,
              cellsDir,
              clientPath: options.clientPath,
              sources: options.sources,
              repoRoot: options.repoRoot,
            }),
          );
        else
          logger.warn(
            `markdown.processor "${processor.name}" is not Sätteri: cells stay static code`,
          );
        updateConfig({
          vite: {
            plugins: [
              cellsVitePlugin({ cellsDir, siteDir: options.siteDir, kitDir: options.kitDir }),
            ],
            // Served unbundled in dev, so its esm.sh imports go through the transform too.
            optimizeDeps: { exclude: ["@observablehq/notebook-kit"] },
            // One copy, whoever imports it: React for the site's cells and the kit's runtime;
            // Astro and Starlight for a design's components, which live outside the kit
            // (`@astrojs/starlight/components` resolves to the kit's Starlight).
            resolve: { dedupe: ["react", "react-dom", "astro", "@astrojs/starlight"] },
            // Cells may start Workers that are ES modules (with top-level await).
            worker: { format: "es" },
          },
        });
      },
    },
  };
}
