# Prototype: the generic site generator

A working prototype of the **site generator** decided on
[statewalker-root#469](https://github.com/statewalker/statewalker-root/issues/469) (ADR
`subjects/sites/adr/2026-11-29-generic-site-generator.md` in statewalker-root), on the map
[statewalker-root#232](https://github.com/statewalker/statewalker-root/issues/232). It is the
basis for the real `@statewalker/site-generator`, `site-theme` and `site-checks` packages.

It builds a static site from the `site/` folder of **any Git repository** (or a local folder),
knows nothing about statewalker, and is verified in headless Chromium.

**Status in this repository.** It sits here, beside the notebook packages it uses, as the
**reference code and solutions** the kit packages start from: copy and adapt from it, don't
depend on it. It is outside the pnpm workspace (its own `package.json` and lockfile, installed
with `--ignore-workspace`), so the workspace's CI, typecheck and releases don't touch it. It is
removed once the kit is delivered and ready to use (#42).

**Next engine:** [`iso/`](iso/README.md) is the isomorphic version decided on 2026-11-30: no Astro,
Vite or Node; FilesApi in and out; the same build in Node and inside a browser tab, from a
webrun-vcs bare clone. It passes the same 76 checks. The kit follows `iso/`; this Astro version
stays as the reference for the checks and the fixture.

## Use

```sh
pnpm install --ignore-workspace
# local folder
node --experimental-strip-types src/cli.ts build fixtures/demo-repo --out dist
# any URL git can clone, at a ref, with the project in a subfolder
node --experimental-strip-types src/cli.ts build https://github.com/statewalker/statewalker-knowledge \
  --ref main --path protos/site-generator/fixtures/demo-repo --out dist
# a preview build: no statistics script, noindex everywhere
node --experimental-strip-types src/cli.ts build <repo> --preview --out dist-preview
# check only (what project CI runs): parse, compile cells, snippets, nav, config; no Astro
node --experimental-strip-types src/cli.ts check fixtures/demo-repo
# verify a built site in Chromium and take screenshots
node --experimental-strip-types test/verify.ts dist screenshots
```

## What a `site/` folder holds

```
site/
  site.config.ts        defineSite({...}): title, url, theme, themeOverride, nav (table of contents),
                        packages (workspace sources cells may import), repoFiles, redirects, headers, analytics
  pages/**/*.md         notebook pages: Markdown + live js/ts/jsx/tsx cells; front matter title/description/tags
  components/*.tsx      site-specific React components (import: the theme, react, the project's packages)
  data/                 static files, and build-time data loaders (`name.ext.ts` -> `data/name.ext`)
  theme/overrides.css   the site's identity: token overrides on top of the theme
```

No `package.json`: the generator supplies Astro, React, Tailwind and the theme, so the project's
lockfile never carries the site toolchain.

## How it works

| Step | Code | Notes |
|---|---|---|
| Source adapter | `src/source.ts` | local folder, or `git clone --depth 1 --branch <ref>`; records the commit |
| Config | `src/generate.ts` (`jiti`) | `site.config.ts` imports `defineSite` from `@statewalker/site-generator`, aliased to `src/config.ts` |
| Page models | `src/pages.ts` | `@statewalker/notebook-build` 0.5.0 `parseMarkdown` + `transpileNotebook` (js, ts, jsx, tsx); prose via markdown-it; `src="file#region"` snippets cut from project files; nav from `nav` then folder order |
| Data | `src/generate.ts` | `site/data` copied; loaders run in Node at build time |
| Build | `src/generate.ts` | writes a throwaway Astro project under `.work/`: one `.astro` page per page model plus one cell module of notebook-kit `define()` calls; Astro 7 + React + Tailwind 4; Vite aliases `@site`, the theme and each workspace package; notebook-kit's `esm.sh` imports (Inputs, Plot, htl, d3-dsv, React) aliased to bundled packages, so pages load nothing off-origin |
| Theme | `theme/` | `Layout.astro` (nav, SEO head, JSON-LD, statistics script, footer with commit), `theme.css` (shadcn tokens, light/dark), `ui/button.tsx` (`Button`, `Card`) |
| Extras | `src/generate.ts` | `_headers`, `_redirects` (Cloudflare/Netlify format), `robots.txt`, `sitemap.xml`, `build.json` (repo, commit, pages, cells) |

## Results (2026-11-30)

Fixture `fixtures/demo-repo`: one package (`@demo/greeter`), 4 notebook pages, 3 rendered repository
files (README, GLOSSARY, CHANGELOG), 1 site component, 1 CSV, 1 data loader, a theme override.

- `check`: 7 pages, 20 live cells, 0 problems, 0.2 s. A missing snippet file and a cell with a
  syntax error are both reported, exit code 1.
- `build`: 7 pages, 20 live cells, from a local folder and from a `file://` Git URL at a branch;
  `--preview` emits `noindex` and `Disallow: /` and no statistics script.
- `verify`: **76 checks passed, 0 failed**, in headless Chromium:
  - every page: no failed cell, no page or console error, nothing fetched off-origin, one root per
    live cell, title, canonical link, statistics script tag;
  - `js` cells: `Generators.now` ticks; `Inputs.range` / `Inputs.text` / `Inputs.radio` drive
    dependent cells;
  - `ts` cell imports the project's workspace source (`@demo/greeter`) and recomputes on input;
  - `jsx` cell renders the theme's `Card`; `tsx` cell renders the site's `Counter` (theme `Button`
    + workspace `fibonacci`), remounts when the slider changes, keeps its own React state on click;
  - data: Plot chart and `Inputs.table` from `site/data/sales.csv`, filtered by a radio; the data
    loader's output is read;
  - dark mode; no horizontal scroll at 390 px; `_headers`, `_redirects`, `sitemap.xml`, `robots.txt`.

Screenshots in `screenshots/`: `home`, `guide-getting-started`, `guide-live-cells`,
`live-cells-before` / `live-cells-after` (slider at 10, name changed, two clicks),
`live-cells-dark`, `guide-data`, `data-mobile`, `readme`, `glossary`, `changelog`.

## Not in the prototype

- Cell type checking (`notebook-typecheck`), the API reference (`site-api-reference`), link and
  accessibility checks, demo smoke tests.
- Search, syntax highlighting, social card images, tag index pages, the `site-preset` rules
  (required sections, glossary lint).
- Themes resolved from npm: the theme is a local folder registered by name (`THEMES`).
- Incremental builds: every build regenerates the Astro project.
- The site registry, publishing and the service wrapper: the generator stops at `dist/`.

## Findings for the real packages

1. `notebook-build`'s `parseMarkdown` and `transpileNotebook` are enough for page models; its
   `renderPage` is not used (Astro renders the page, Vite bundles the cell module).
2. notebook-kit's stdlib reaches `esm.sh` for Inputs, Plot, React and some CSS. Aliasing those
   imports (and rewriting one CSS `@import`) to bundled packages makes the pages self-contained.
   Libraries a page doesn't use (DuckDB, Leaflet, Mermaid, …) stay as lazy `esm.sh` imports that
   never load. The real kit should list which ones it bundles.
3. Workspace packages are plain Vite aliases from `site.config.ts` `packages`: cells and site
   components run against current source, not npm.
4. As in Observable Framework, only a cell that is a single expression displays itself; others
   call `display()`.
5. One Astro page per page model plus one cell module per page keeps Astro, React and the
   Observable runtime apart. The model (`build.json`) has no Astro in it, so a `NotebookSite`
   service could render the same models.
