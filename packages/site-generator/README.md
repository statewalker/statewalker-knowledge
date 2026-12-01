# @statewalker/site-generator

Builds a static site from a project's `site/` folder. The core is isomorphic: it takes FilesApi
instances in and out and imports nothing from Node, so the same build runs under Node and in a
browser tab (ADR `subjects/sites/adr/2026-11-30-isomorphic-site-generator.md` in statewalker-root).
Private until the kit's first release.

```sh
site-generator build path/to/project --out dist [--preview]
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
2. Every `site/pages/**/*.md` becomes a page model (`notebook-build` parses and transpiles its cells).
3. The theme's `Layout` is bundled once and rendered per page with `react-dom/server`.
4. Each page with live cells gets one module of notebook-kit `define()` calls, bundled by
   webrun-bundler with pinned packages (`PINS`).
5. Tailwind compiles only the classes the theme and the pages use, over the theme's tokens.
6. Front-matter `tags` must come from the config's `tags` vocabulary (an undeclared tag is a
   problem). Each tag gets a page at `/tags/<tag>/`, and `/tags/` lists them with a filter.
7. Every page's head carries the description, canonical URL, Open Graph and Twitter tags, one
   `article:tag` per tag and JSON-LD (`TechArticle` in its `WebSite`); no keywords meta. The
   config's `ogImage` (relative to `site/`) is copied to `/social-card.<ext>`: the site's one
   social card.
8. `_headers` sets the security headers and a strict CSP: `default-src 'self'`, inline scripts
   only by the hash of the ones the theme renders, the statistics host (`analytics.src`) for
   scripts and events, plus the config's `csp` extension per directive
   (`csp: { "frame-src": ["https://demo.example.com"] }`). `robots.txt` names `sitemap.xml`,
   which lists every page and tag page (both need the config's `url`).
9. `build.json` records the pages and their cells.

A preview build (`preview: true`, `--preview`) is marked `noindex` three ways: a robots meta on
every page, `X-Robots-Tag: noindex` in `_headers` and `Disallow: /` in `robots.txt`.

Snippets, data, `_redirects` and the browser host follow in later tickets of the spec
statewalker-root#490.

## Tests

- `pnpm test`: `generate()` over an in-memory project (Seam 1), and a browser bundle of the core
  that must not import `node:*`. The first run fetches packages from the npm registry into
  `node_modules/.cache/site-generator-packages`.
- `pnpm test:browser`: builds the fixture with the CLI, serves it with its `_headers` applied
  and opens every page in Chromium (Playwright): no console error, no CSP violation.
  `SITE_SCREENSHOT=page.png` keeps a screenshot.
