# Prototype: the isomorphic site generator

The engine decided in
[statewalker-root#473](https://github.com/statewalker/statewalker-root/issues/473) (ADR
`subjects/sites/adr/2026-11-30-isomorphic-site-generator.md` in statewalker-root), proven by
[statewalker-root#484](https://github.com/statewalker/statewalker-root/issues/484). It builds the
same fixture site as the Astro prototype one folder up (`../fixtures/demo-repo`) without Astro,
Vite or Node: **FilesApi in, FilesApi out**, the same code in Node and in a browser tab.

Like the Astro prototype, it is reference code for the kit packages, outside the pnpm workspace,
removed once the kit ships (#42).

## Use

```sh
# from protos/site-generator, after pnpm install --ignore-workspace
# Node: a folder, or any git URL through a webrun-vcs bare clone (kept in iso/.cache/repos)
node --experimental-strip-types iso/src/hosts/node.ts build fixtures/demo-repo --out dist-iso
node --experimental-strip-types iso/src/hosts/node.ts build https://github.com/statewalker/statewalker-knowledge.git \
  --ref main --path protos/site-generator/fixtures/demo-repo --out dist-iso
# the same build inside a Chromium tab, its output written to a folder
node --experimental-strip-types iso/test/browser-build.ts fixtures/demo-repo dist-iso-browser
# the same 76 browser checks as the Astro prototype
node --experimental-strip-types test/verify.ts dist-iso iso/screenshots/node
node --experimental-strip-types test/verify.ts dist-iso-browser iso/screenshots/browser
```

## How it works

| Step | Code | Notes |
|---|---|---|
| Sources | `src/sources/git-source.ts`, `commit-files.ts` | webrun-vcs fetches into a **bare** repository on a FilesApi (`vcs-store-files`, smart HTTP, depth 1, incremental later); a commit is exposed as a **read-only FilesApi** (the adapter the ADR moves into webrun-vcs); a project folder in the repository is a `CompositeFilesApi` chroot. Native `git` reads the bare repository. |
| Workspace | `src/core/bundler.ts` | a `CompositeFilesApi`: `/project` (the source), `/theme` (the theme package), `/entries` (generated modules), `/package.json` (the pinned versions) |
| Config | `src/core/generate.ts` | `site/site.config.ts` bundled by webrun-bundler and imported from source text (a data URL in Node, a Blob URL in a tab); `@statewalker/site-generator` is a generated module |
| Page models | `src/core/pages.ts` | `notebook-build` `parseMarkdown` + `transpileNotebook`; front matter with `yaml`; snippets read through the FilesApi |
| Data | `src/core/generate.ts` | static files copied; loaders bundled and run with `{ files, fetch }` only |
| Theme | `theme/Layout.tsx`, `theme/ui/button.tsx`, `theme/theme.css` | React components bundled once and rendered per page with `react-dom/server` `renderToString` |
| Client bundles | `src/core/bundler.ts` | one bundle per page with live cells: webrun-bundler (esbuild-wasm), packages from the npm registry (`webrun-modules`), pinned (`src/hosts/pins.ts`) and cached in a FilesApi package store (`src/core/packages.ts`); notebook-kit's esm.sh imports replaced by bundled packages (Inputs, Plot, htl, d3-dsv, React) or by stubs that fail only if used |
| CSS | `src/core/styles.ts` | Tailwind 4 `compile()` with Tailwind's stylesheet read from the package store; only the classes found in the theme, the site's components and the pages (24 KB) |
| Hosts | `src/hosts/node.ts`, `src/hosts/browser.ts` | Node: `NodeFilesApi`, esbuild-wasm, a bare-clone store. Browser: `MemFilesApi` (OPFS works the same way), esbuild-wasm initialized in the page |

`src/core/` and `src/sources/` import nothing from Node. `test/browser-build.ts` bundles the
browser host with `platform: "browser"`, so a `node:*` import would fail it.

## Results (2026-11-30)

| Build | Time | Notes |
|---|---|---|
| Node, first run | 10.7 s | 88 packages fetched from the registry into the package store |
| Node, next runs | 6.7–7.1 s | all 88 packages from the store; bundles take 5.6 s of it |
| Node, from GitHub | 7.9 s | the webrun-vcs bare clone of statewalker-knowledge took 0.9 s |
| Chromium tab | 11.9–12.5 s | fresh in-memory store (176 registry requests); 64 MB JS heap; host bundle 2.5 MB |

- **76 of 76 browser checks pass** on the output of the Node build, of the build from GitHub and
  of the build inside the tab: every cell runs, nothing is fetched off-origin, inputs drive the
  dependent cells, the TSX site component keeps its React state, the Plot chart and table filter,
  the data loader's output loads, dark mode, phone width, `_headers`, `_redirects`, sitemap, robots.
- The Node and the tab builds are **byte-identical** except `build.json` and the data loader's
  output (they record when and where they ran).
- Screenshots of the site the tab built: `screenshots/browser/` (the Node build is byte-identical; `verify` writes its screenshots to `screenshots/node/`, not committed).

## Findings for the real packages

1. **No code splitting yet.** webrun-bundler returns one file, so each page bundle repeats the
   runtime, Inputs, Plot and React (about 1.2 MB per page; the Astro build shares chunks: 1.3 MB
   for the whole site). The kit needs shared chunks (esbuild `splitting` through webrun-bundler).
2. **notebook-kit's esm.sh imports.** Without splitting, esbuild hoists the static esm.sh imports
   of lazily used libraries (DuckDB, Leaflet, Mermaid…) into every bundle. Stubbing every esm.sh
   URL the site doesn't bundle keeps pages off-origin; the stub throws only if the library is used.
3. **Registry access from a tab** works through `fetch` with the registry's CORS headers. GitHub's
   smart HTTP has no CORS, so a browser host reads git sources through a CORS proxy or gets them
   from a host that fetched them.
4. **Pinned versions** keep one React and one runtime per page: `npmPackages()` alone would take
   the project's ranges, and a project without React in its `package.json` gets "latest".
5. **Cross-mount writes**: the core writes only to `out`; sources are read-only by construction.
