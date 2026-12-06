import { registerHooks } from "node:module";

const kitUrl = import.meta.url;
let registered = false;

/**
 * A site's own modules (its generators, its design) import the kit that runs them:
 * `@statewalker/site-astro` and its subpaths resolve from the kit, wherever the site folder is.
 * A site run with `pnpm dlx @statewalker/site-astro` has no copy of its own to find, and a site
 * that installed one still gets the copy that builds it.
 */
export function resolveKitFromSite(): void {
  if (registered || typeof registerHooks !== "function") return;
  registered = true;
  registerHooks({
    resolve(specifier, context, next) {
      if (/^@statewalker\/site-astro(\/|$)/.test(specifier) && context.parentURL !== kitUrl)
        return next(specifier, { ...context, parentURL: kitUrl });
      return next(specifier, context);
    },
  });
}
