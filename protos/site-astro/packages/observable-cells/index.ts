import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isSatteriProcessor } from "@astrojs/markdown-satteri";
import type { AstroIntegration } from "astro";
import { satteriCells } from "./satteri.ts";
import { cellsVitePlugin } from "./vite.ts";

/** Observable cells in Markdown (```js cell), bundled by Vite with the site's packages and local files. */
/**
 * `cacheKey` names what else the rendered Markdown depends on (the design: its code theme is in
 * the cached HTML). Rendered Markdown is cached by Astro (`.astro/data-store.json` in dev,
 * `cacheDir` in builds); it is dropped when the key changed or the generated cell modules are
 * gone, since a cached page names a module and is not rendered again.
 */
export function observableCells({
  siteDir,
  cellsDir,
  cacheKey = "",
}: {
  siteDir: string;
  cellsDir: string;
  cacheKey?: string;
}): AstroIntegration {
  return {
    name: "@statewalker/observable-cells",
    hooks: {
      "astro:config:setup"({ config, updateConfig, logger }) {
        // The key is kept beside the dev data store, which is the project root's (shared by
        // every site a kit builds), and checked against the cells directory.
        const stamp = fileURLToPath(new URL(".astro/observable-cells-key", config.root));
        if (
          !existsSync(cellsDir) ||
          !existsSync(stamp) ||
          readFileSync(stamp, "utf8") !== cacheKey
        ) {
          for (const dir of [new URL(".astro/", config.root), config.cacheDir])
            rmSync(fileURLToPath(new URL("data-store.json", dir)), { force: true });
          mkdirSync(cellsDir, { recursive: true });
          mkdirSync(fileURLToPath(new URL(".astro/", config.root)), { recursive: true });
          writeFileSync(stamp, cacheKey);
          logger.info("content cache dropped (new cells directory or design)");
        }
        const processor = config.markdown.processor;
        if (isSatteriProcessor(processor))
          processor.options.mdastPlugins.push(satteriCells({ cellsDir, root: siteDir }));
        else
          logger.warn(
            `markdown.processor "${processor.name}" is not supported: cells stay static code`,
          );
        // notebook-kit is served unbundled in dev, so its esm.sh imports go through the plugin too.
        updateConfig({
          vite: {
            plugins: [cellsVitePlugin({ cellsDir, siteDir })],
            optimizeDeps: { exclude: ["@observablehq/notebook-kit"] },
          },
        });
      },
    },
  };
}
