// Loads `site/site.config.ts` in Node without the generator installed: Node strips the types and a
// resolve hook answers `@statewalker/site-generator` with a module exporting `defineSite`.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const GENERATOR = "@statewalker/site-generator";
const GENERATOR_MODULE = `data:text/javascript,${encodeURIComponent(
  "export const defineSite = (config) => config;",
)}`;

let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === GENERATOR || specifier.startsWith(`${GENERATOR}/`)) {
        return { url: GENERATOR_MODULE, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
}

/**
 * The site config of the project at `projectDir` (the folder that holds `site/`), or `undefined`
 * when it has no `site/site.config.ts`. Throws when the config cannot be imported.
 */
export async function loadSiteConfig(projectDir: string): Promise<unknown> {
  const path = join(resolve(projectDir), "site/site.config.ts");
  if (!existsSync(path)) return undefined;
  hook();
  const mod = (await import(pathToFileURL(path).href)) as { default?: unknown };
  return mod.default;
}
