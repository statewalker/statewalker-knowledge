# Prototype: project sites on Astro + Starlight with Observable cells

A working prototype of the site stack decided on 2026-12-05 (statewalker-root ADR
`subjects/sites/adr/2026-12-05-astro-starlight-observable-cells.md`, research note
`subjects/sites/research/astro-starlight-observable-cells.md`). It is the reference the new kit's
tickets start from: copy and adapt from it, don't depend on it. Like `../site-generator/`, it is
outside the pnpm workspace (its own `package.json` and `package-lock.json`, npm workspaces), so the
workspace's CI, typecheck and releases don't touch it. It is removed once the kit ships.

![cellb.dev's home on the prototype](screenshots/light-home.png)

## What it shows

- **Content separate from design.** A site folder holds only content: `site.json` (title, nav,
  locales, the repository files rendered in place, redirects, the default design), Markdown in
  `content/`, the site's own code in `lib/`, UI strings in `i18n/`. A design is a Starlight plugin
  (tokens, component and layout overrides, code theme) that never reads content. The same content
  builds with any design: `--design <name>`.
- **Observable cells in Markdown.** ```` ```js cell ````, ```` ```ts cell ```` and
  ```` ```tsx cell ```` fences, and `${…}` in prose, run in the page with Observable's own semantics
  (notebook-kit's transpiler and runtime). Cells import npm packages and the site's or the
  repository's TS/TSX files; Vite bundles each page's cells. Other fences stay static.
- **Generated pages.** A site may name generators in `site.json`; each writes Markdown, data,
  files to serve and sidebar entries before the build.
- **cellb.dev on it** (`sites/cellb-dev`): its pages and repository docs, its own design (`designs/cellb`, from
  `apps/website`'s look), live examples running the repository's own counter Worker on CellB, and
  the 88 conformance pages generated from `packages/cellb/conformance` with their in-tab runner.

## Layout

| Folder | What it is |
|---|---|
| `kit/` | the one Astro project and the CLI: `sw-site <dev\|build\|preview> <site> [--design <name>]` |
| `packages/site-base/` | content to Starlight: `site.json` → sidebar, locales, front-matter kinds, the repository Markdown loader, `src="…"` fences, repo links |
| `packages/observable-cells/` | cell fences → one notebook-kit module per page (Sätteri plugin, Vite plugin, client runtime) |
| `designs/*` | `classic`, `paper`, `wide` (a layout design), `cellb` (cellb.dev's look) |
| `sites/cellb` | a three-page demo of cells (d3, TS, React) |
| `sites/vcs` | webrun-vcs's docs and package READMEs, with a French locale |
| `sites/cellb-dev` | cellb.dev, with generated conformance pages |
| `scripts/` | `cells-check.cjs` (cells run, no console errors), `conformance-check.mjs` (press Run on every conformance page) |

## Run it

```sh
npm install --no-bin-links     # once
# sites that render a repository read it through a `repo` link in the site folder
ln -s <cellb.dev checkout> sites/cellb-dev/repo
ln -s <webrun-vcs checkout> sites/vcs/repo
# cellb-dev also needs the checkout's own data: (cd <cellb.dev>/apps/website && pnpm install && pnpm examples)

node kit/cli.mjs dev sites/cellb                      # live reload
node kit/cli.mjs build sites/cellb-dev                # → sites/cellb-dev/dist/cellb
node kit/cli.mjs build sites/vcs --design paper
node scripts/conformance-check.mjs                    # 88 pages, 73 equal, 15 known differences
```

Measured in the cloud sandbox (Node 22): `dev` ready in 1.8 s, edits shown in 0.3 to 0.7 s;
builds of 3 pages in about 3 s, 49 pages in about 5 s, 138 pages (cellb.dev) in 6 to 14 s.

## Pitfalls it found

The research note lists them. The ones a kit must keep:
- Astro 7's Markdown processor is Sätteri: plugins go on `markdown.processor.options.mdastPlugins`.
- Starlight's asides and heading anchors run only in `markdown.processedDirs`: every content folder
  (site, generated, repository) must be listed.
- One `cacheDir` per design, and the content data store dropped when the site, the design or the
  generated cell modules change.
- notebook-kit's stdlib imports `https://esm.sh/…`: rewritten to installed packages by a Vite
  transform (not `resolveId`), and notebook-kit excluded from `optimizeDeps`.
- Workers started by cells need `vite.worker.format: "es"`.

## Screenshots

`screenshots/`: cellb.dev's home and live cells, a conformance page before and after Run, a known
difference, the generated sidebar, the same content in three designs, and the French vcs page.
