# @statewalker/site-generator

Builds a static site from a project's `site/` folder. The core is isomorphic: it takes FilesApi
instances in and out and imports nothing from Node, so the same build runs under Node and in a
browser tab (ADR `subjects/sites/adr/2026-11-30-isomorphic-site-generator.md` in statewalker-root).
Private until the kit's first release.

```sh
site-generator build path/to/project --out dist [--preview]
site-generator fetch sites.json [--site <name>] [--repos dir]
site-generator build-all sites.json --out dist [--repos dir] [--preview]
site-generator build sites.json --site <name> --out dist [--repos dir] [--preview]
site-generator demos sites.json [--site <name>] --out demos-dist [--work dir] [--repos dir] [--force]
site-generator init path/to/project [--title name]
```

`init` starts a site: it writes `site/site.config.ts` (naming `@statewalker/site-preset`, with a
described tag vocabulary) and one page per section the preset requires (home, getting started,
concepts, architecture, API reference, glossary), which pass `site-generator check` as written. It
refuses a project that already has `site/`. The core's `initSite(files, { title })` does the same
over any FilesApi.

```ts
import { generate } from "@statewalker/site-generator";

const { problems } = await generate({ source, out, theme, cache, esbuild });
```

`source` holds `site/`, `out` receives the site, `theme` is the `@statewalker/site-theme` package's
files and `cache` keeps the npm packages fetched for the build. `esbuild` is esbuild-wasm, initialized
by the host.

## What a build does

1. `site/site.config.ts`, written with `defineSite`, is bundled and imported from source text;
   `@statewalker/site-generator` resolves to a generated module. An import it makes that cannot
   be resolved is a problem of the file the import is in, naming the specifier
   (`site/site.config.ts: cannot resolve import "./settings.ts"`), and the build stops there; the
   same holds for data loaders (step 3) and for the theme's render entry (step 4), whose
   unresolvable imports go under `build`, naming the theme file.
2. Every `site/pages/**/*.md` becomes a page model (`notebook-build` parses and transpiles its
   cells), then each `repoFiles` entry (README, GLOSSARY, CHANGELOG…) under its slug. A fence
   ```` ```ts src="packages/x/src/index.ts#greet" ```` shows the lines between `#region greet` and
   `#endregion` of that file. The navigation is `nav`, then every unlisted page in folder order.
   Cells and `site/components/` import `packages` (workspace source), `@site/...`, the theme and
   React; notebook-kit's esm.sh imports map to bundled Inputs, Plot, htl, d3-dsv and React, and any
   other esm.sh URL is a stub that throws only when used, so a page fetches nothing off-origin.
   Cells also import npm packages, bundled into the site, by a bare name (`import * as Plot from
   "@observablehq/plot"`) or in Observable's notation `npm:<name>[@<range>][/<subpath>]`
   (`npm:@observablehq/plot`, `npm:d3-dsv@3`, `npm:@observablehq/plot/dot`), default and named
   imports alike. The version: a name in `PINS` (React, the notebook runtime, Inputs, Plot, htl,
   d3-dsv) always gets its pin, one copy for the site; any other name gets the `npm:` range when
   there is one, else the range its importer's `package.json` declares (a package's own
   dependencies), else the latest. An `npm:` range a pin does not satisfy (`npm:react@17`; a
   dist-tag such as `@latest` satisfies none) keeps the pin and is a problem of the page:
   `import "npm:react@17": react is pinned to 19.3.1 for the whole site`. An import that cannot be
   resolved is a problem of the page that has the cell, naming the specifier
   (`cannot resolve import "npm:x": registry 404 for x`); one failing inside a package names the
   importing file under the page `build`.
   Relative links in a page are resolved against its source file's folder: a Markdown file that
   is a page (`site/pages/`, `repoFiles`) links to that page (`../architecture.md#x` is
   `/architecture/#x`), any other file under `site/pages/` is copied to the same path in the site
   (`site/pages/media/logo.png` is `/media/logo.png`), a media file elsewhere in the repository is
   copied under `/_media/<path>`, another repository file links to the config's `repository`
   (`https://github.com/<org>/<repo>/blob/main`), and a missing target is a problem
   (`broken link: ./gone.png`). So repository docs keep working links when rendered as pages, and
   a page's images sit next to it.
3. `site/data/` files are copied to `/data/`; a loader `name.ext.ts` runs at build time with
   `{ files, fetch }` (`files` is `site/`) and its result is written as `/data/name.ext`.
4. The theme's `Layout` is bundled once and rendered per page with `react-dom/server`.
5. Each page with live cells gets one module of notebook-kit `define()` calls (the cells'
   imports made static imports of it). webrun-bundler bundles these modules and the tag filter in
   one run with pinned packages (`PINS`): what two or more import (the notebook runtime, React,
   Plot…) goes to shared `chunk-<hash>.js` files beside them in `/_assets/`, so it is shipped once
   for the site, and what notebook-kit loads on first use stays in chunks of its own. The demo
   fixture's JavaScript went from 4.77 MB (four self-contained page bundles) to 1.19 MB in all,
   of which a page loads 54 to 281 KB before any lazy chunk.
6. webrun-tailwind (used-classes mode, its own copy of Tailwind's stylesheets) compiles only the
   classes the theme, the site's components and the pages use, over notebook-kit's styles, the
   theme's tokens and the site's `themeOverride`.
7. Front-matter `tags` must come from the config's `tags` vocabulary (an undeclared tag is a
   problem). Each tag gets a page at `/tags/<tag>/`, and `/tags/` lists them with a filter.
8. Every page's head carries the description, canonical URL, Open Graph and Twitter tags, one
   `article:tag` per tag and JSON-LD (`TechArticle` in its `WebSite`); no keywords meta. The
   config's `ogImage` (relative to `site/`) is copied to `/social-card.<ext>`: the site's one
   social card.
9. The config's `api` packages (npm name -> package folder) get API reference pages from TypeDoc
   JSON (`@statewalker/site-api-reference`), the README first, under one "API reference" nav group.
   The core cannot run TypeDoc: the host passes `typedoc` (the CLI passes `runTypedoc`).
10. `_redirects` holds `redirects` (`from to 301`). `_headers` sets the security headers and a
    strict CSP: `default-src 'self'`, inline scripts only by the hash of the ones the theme
    renders, the statistics host (`analytics.src`) for scripts and events, plus the config's `csp`
    extension per directive (`csp: { "frame-src": ["https://demo.example.com"] }`). `robots.txt`
    names `sitemap.xml`, which lists every page and tag page (both need the config's `url`).
    Live cells run under that CSP: the pinned htl and d3-dsv are patched as they load
    (`src/core/csp-safe.ts`), so no inline handler is parsed and no row is built with `eval`.
11. `build.json` records the repository and commit built from, the build time, the pages and
    their cells.

Missing snippet files or regions, cell syntax errors, imports that cannot be resolved (in cells,
the config, data loaders or the theme), cell imports that ask a pinned package at another range, nav entries naming no page, missing `packages` or
`repoFiles` entries, failing loaders and undeclared tags are returned as `problems`.

A preview build (`preview: true`, `--preview`) is marked `noindex` three ways: a robots meta on
every page, `X-Robots-Tag: noindex` in `_headers` and `Disallow: /` in `robots.txt`.

Statistics: a normal build with `analytics` (or the host's `analytics` option) loads the Umami
script on every page with the site's website id, and the theme's script records its events
(see `@statewalker/site-theme`). A preview build has no statistics script and no statistics host
in its CSP. Every footer links the privacy page (`privacy`, or the host's `privacy` option); a
build with statistics and no privacy page is a problem: visitors are told what is measured.

## Sites from a registry

`fetch <uri>` creates or updates the bare clones of a registry's git repositories (`--site <name>`:
one site's), `build-all <uri>` then builds every site into `<out>/<name>/`, `build <uri> --site
<name>` one of them. The registry (`sites.json`) is plain JSON read from a path or an `https://` URL
(a registry read from a URL may name `https://` git remotes only, never a local path, a plain
`http://` remote or a `tokenEnv`):

```json
{
  "defaults": {
    "statistics": { "src": "https://stats.statewalker.com/script.js" },
    "privacy": "https://statewalker.com/privacy/"
  },
  "sites": [
    {
      "name": "httpeers",
      "repo": "https://github.com/statewalker/httpeers.git",
      "ref": "main",
      "path": ".",
      "domain": "httpeers.com",
      "demos": ["demo.httpeers.com"],
      "sources": { "root": "https://github.com/statewalker/statewalker-root.git" },
      "statistics": "<umami website id>",
      "tokenEnv": "SITES_HTTPEERS_TOKEN"
    }
  ]
}
```

- `repo` is a git URL (smart HTTP) or a local path, relative to the registry's folder. A git
  repository is kept as a webrun-vcs bare clone under `--repos` (default
  `~/.cache/statewalker-site-generator/repos`), which `fetch` creates and updates incrementally
  (depth 1); the builds read it through `commitFilesApi`, with no checkout, no native git and no
  network: every git entry, public or private, is fetched by `fetch` beforehand, and a build that
  finds no clone of an entry's ref reports a problem telling to run `fetch`. A local path is read
  as it is; `build.json` gets its checkout's commit when it is one.
- `ref` (git only) is a branch, a tag or a full ref; by default the remote's HEAD. `path` is the
  folder of the repository that holds `site/`.
- `sources` mounts more repositories (a URL or path, or `{ repo, ref, path, tokenEnv }`)
  read-only under `sources/<name>/`: snippets, the preset (the root glossary under
  `sources/root/`) and the checks read them there.
- `tokenEnv` names the environment variable holding a private remote's token. Only `fetch`
  reads it, and sends it to that remote's git requests only (HTTP Basic, `x-access-token`);
  `fetch` imports no site code. `build-all` and `build --site` never read a token and make no git
  request. Site code (the config, data loaders) runs in the build's process as the same user, and
  on Linux a process can read the environment of any process of its user (`/proc/<pid>/environ`,
  a parent's too, even after the variable is deleted), so a token must never be in a build's
  environment: the central build runs `fetch` in a CI job of its own (its runner runs no site
  code) and hands the clones to the build job. A build that finds such a variable set warns. A
  URL carrying credentials (a user name or a password) is refused.
- An existing `<out>/<name>/` is emptied only when it holds a `build.json` from an earlier build.
- `statistics` with `defaults.statistics.src` sets the build's `analytics` (Umami);
  `defaults.privacy` is the privacy page every site's footer links.
- API reference pages need TypeDoc on disk: for a git site the CLI writes the commit's files (no
  `node_modules`, no `.git`) into a temporary folder, runs TypeDoc there and removes the folder
  (`src/hosts/checkout-typedoc.ts`); nothing is written into the clone. No dependency is
  installed, so a package importing types the commit alone cannot resolve (another package's, a
  workspace sibling's through `node_modules`) is a problem naming it, as a local build without
  installs reports it.

The core does the same over any FilesApi (`fetchSite(entry, host)` then `openSite(entry, host)`,
`fetchGitSource`, `readGitSource`, `openGitSource`,
`parseSiteRegistry`); the CLI supplies the Node host (`src/hosts/node-sources.ts`).

## Demos

A site declares its demos in `site.config.ts`; each is an app built from the project and
published on an origin of its own:

```ts
export default defineSite({
  title: "httpeers",
  demos: [
    {
      name: "chat",
      title: "Chat",
      description: "Two peers chatting over the mesh.",
      domain: "demo.httpeers.com", // listed under the site's "demos" in sites.json
      dir: "demos/chat", // where the commands run; default: the project root
      paths: ["demos/chat", "packages/client"], // a change here rebuilds it; default: [dir]
      install: "pnpm install --frozen-lockfile",
      build: "pnpm build",
      outputs: "dist", // relative to dir: what is published
      test: "pnpm test",
      headers: { "Cross-Origin-Opener-Policy": "same-origin" },
      env: { DEMO_MODE: "public" }, // non-secret only
    },
  ],
});
```

`site-generator demos <sites.json>` runs them through the Node-only
`@statewalker/site-generator-demos`. Like `build-all`, `demos` reads git sites from the clones
`site-generator fetch` made, never reads a `tokenEnv` variable, sends no git request, and opens
every site before running any site's code. Each project is then checked out from its clone (or
local folder) under `--work`, each demo
installed, built and tested with a clean environment (`PATH`, a home folder of the runner's own,
`CI=true` and the declared `env`; nothing else of the runner's environment, so no token and no
publishing key), and its outputs published to `<out>/<domain>/` only when its test passes. A
failing demo keeps its last passing folder. `<out>/_status/<site>.json` records every verdict. A
demo whose declaration and paths did not change since its last run is skipped; `--force` runs
it anyway (the weekly and on-demand runs). `build-all --demos <out>` gives each site a `demos/`
page listing every demo with a published build; a failing one stays listed, marked as showing
its last passing version, since that is what its domain still serves. A site whose `site.config.ts` cannot be bundled (an import
that does not resolve) is reported as `build` reports it, `✗ <site>: site/site.config.ts: cannot
resolve import "<spec>"`; its status file is left as it was, the other sites' demos still run, and
the run exits 1.

## In a browser tab

`@statewalker/site-generator/browser` builds a site in a tab, for previews:

```ts
import { generateInBrowser, opfsFolder } from "@statewalker/site-generator/browser";

const { out, problems } = await generateInBrowser({
  wasmURL: "/esbuild.wasm", // esbuild-wasm's esbuild.wasm, served by the page
  source, // the project, as a FilesApi
  theme, // the theme package's files
  cache: await opfsFolder("site-generator-packages"), // kept between visits; default: memory
});
```

esbuild-wasm is initialized once per page. Packages come from registry.npmjs.org through the tab's
`fetch` (the registry sends CORS headers). A tab cannot clone a repository from disk or run
TypeDoc: the page hands over the project as a FilesApi (files a host fetched, or a commit read
through a CORS proxy) and, for API reference pages, a `typedoc` runner of its own. `out` defaults
to an in-memory FilesApi; `opfsFolder(path)` gives a folder of the origin private file system.

## Tests

- `pnpm test`: `generate()` over an in-memory project (Seam 1), and a browser bundle of the core
  and the browser host that must not import `node:*`. The suite reads its host through
  `test/seam-env.ts` and imports nothing from Node, so it can run in a tab too. The first run fetches packages from the npm registry into
  `node_modules/.cache/site-generator-packages`.
  `test/fixtures/demo-repo` is the prototype's demo project, built whole and in broken variants.
  `test/fake-registry.ts` serves small fixture packages through a `fetch` stub (cells' `npm:`
  imports and their ranges, `test/npm-imports.test.ts`).
- `pnpm test` also covers sources and the registry CLI: `openGitSource` and `fetch`, `build-all`/`build
  --site` against native `git http-backend` behind a loopback server (`test/git-server.ts`;
  needs `git` on `PATH`), and one live clone of a public GitHub repository
  (`SITE_GENERATOR_OFFLINE=1` skips it), and `demos` over a fixture with a passing and a
  failing demo (`test/cli-demos.test.ts`) and next to a site whose config does not bundle
  (`test/cli-demos-config.test.ts`).
- `pnpm test:browser`: builds the fixtures with the CLI, serves them with their `_headers`
  applied and opens them in Chromium (Playwright): cells run, inputs drive them, data renders,
  nothing is fetched off-origin, no console error or CSP violation, dark mode and phone width
  work. `SITE_SCREENSHOT=page.png` and `SITE_SCREENSHOTS=<path prefix>` keep screenshots.
  It also runs the Seam 1 suite inside Chromium (`test-browser/runner/`: the suite bundled with
  `vitest` mapped to a small collector and `seam-env.ts` to a tab's host) and checks it runs the
  tests the same collector finds when Node loads the files, all passing; and it builds the demo
  project with the browser host into OPFS and compares it with a Node build byte for byte, apart
  from build metadata (`build.json`'s time and package counts, the demo loader's time and
  runtime). Chromium in the test container does not see the session's proxy, so the tab's
  registry requests are answered from Node.
