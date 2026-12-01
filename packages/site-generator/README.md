# @statewalker/site-generator

Builds a static site from a project's `site/` folder. The core is isomorphic: it takes FilesApi
instances in and out and imports nothing from Node, so the same build runs under Node and in a
browser tab (ADR `subjects/sites/adr/2026-11-30-isomorphic-site-generator.md` in statewalker-root).
Private until the kit's first release.

```sh
site-generator build path/to/project --out dist
```

```ts
import { generate } from "@statewalker/site-generator";

const { problems } = await generate({ source, out, theme, cache, esbuild });
```

`source` holds `site/`, `out` receives the site, `theme` is the `@statewalker/site-theme` package's
files and `cache` keeps the npm packages fetched for the build. `esbuild` is esbuild-wasm, initialized
by the host.

## What a build does

1. `site/site.config.ts`, written with `defineSite`, is bundled and imported from source text;
   `@statewalker/site-generator` resolves to a generated module.
2. Every `site/pages/**/*.md` becomes a page model (`notebook-build` parses and transpiles its
   cells), then each `repoFiles` entry (README, GLOSSARY, CHANGELOG…) under its slug. A fence
   ```` ```ts src="packages/x/src/index.ts#greet" ```` shows the lines between `#region greet` and
   `#endregion` of that file. The navigation is `nav`, then every unlisted page in folder order.
   Cells and `site/components/` import `packages` (workspace source), `@site/...`, the theme and
   React; notebook-kit's esm.sh imports map to bundled Inputs, Plot, htl, d3-dsv and React, and any
   other esm.sh URL is a stub that throws only when used, so a page fetches nothing off-origin.
3. `site/data/` files are copied to `/data/`; a loader `name.ext.ts` runs at build time with
   `{ files, fetch }` (`files` is `site/`) and its result is written as `/data/name.ext`.
4. The theme's `Layout` is bundled once and rendered per page with `react-dom/server`.
5. Each page with live cells gets one module of notebook-kit `define()` calls, bundled by
   webrun-bundler with pinned packages (`PINS`).
6. Tailwind compiles only the classes the theme, the site's components and the pages use, over
   the theme's tokens and the site's `themeOverride`.
7. The config's `api` packages (npm name -> package folder) get API reference pages from TypeDoc
   JSON (`@statewalker/site-api-reference`), the README first, under one "API reference" nav group.
   The core cannot run TypeDoc: the host passes `typedoc` (the CLI passes `runTypedoc`).
8. `_redirects` holds `redirects` (`from to 301`); `build.json` records the pages and their cells.

Missing snippet files or regions, cell syntax errors, nav entries naming no page, missing
`packages` or `repoFiles` entries and failing loaders are returned as `problems`.

`_headers`, the sitemap, tags and the browser host follow in later tickets of the spec
statewalker-root#490.

## Tests

- `pnpm test`: `generate()` over an in-memory project (Seam 1), and a browser bundle of the core
  that must not import `node:*`. The first run fetches packages from the npm registry into
  `node_modules/.cache/site-generator-packages`.
  `test/fixtures/demo-repo` is the prototype's demo project, built whole and in broken variants.
- `pnpm test:browser`: builds the fixtures with the CLI and opens them in Chromium (Playwright):
  cells run, inputs drive them, data renders, nothing is fetched off-origin, dark mode and phone
  width work. `SITE_SCREENSHOT=page.png` and `SITE_SCREENSHOTS=<path prefix>` keep screenshots.
