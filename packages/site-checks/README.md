# @statewalker/site-checks

Checks a project site, the `site/` folder that `@statewalker/site-generator` builds. Project CI runs
it with `pnpm dlx`, so a project adds no dependency for it. The generator runs its static checks
before it builds. It does not depend on Astro.

```sh
pnpm dlx @statewalker/site-checks@0.1.0 site            # static checks of ./site
pnpm dlx @statewalker/site-checks@0.1.0 runtime dist    # runtime checks of a built site
```

Each problem names the page and the cause, one per line on stderr, and the command exits 1:

```
✗ site/pages/guide/getting-started.md: snippet region not found: packages/greeter/src/index.ts#farewell (line 17)
✗ /guide/data/: nothing fetched off-origin: https://cdn.example.com/x.png
✗ static checks: 4 pages, 1 problems, 0.2 s
```

## The checks

**Static checks** (`site-checks [static] <dir>`, where `<dir>` is the project or its `site/`
folder). They read files only and run in a few hundred milliseconds:

- **config**: `site/site.config.ts` exists and loads; it has a `title` and a `description`; `url` is
  an absolute URL; every `nav` entry names a page; the `packages` entries, the `repoFiles` and the
  `themeOverride` exist.
- **parse**: each page's front matter is a YAML mapping, with a title (or a `# ` heading) and a
  description; each live cell parses and transpiles.
- **fences**: every code fence is closed.
- **snippets**: each `src="file#region"` fence names a project file and a `#region` in it.
- **tags**: each page's `tags` are declared in the config's `tags` (a list of names, or names
  mapped to descriptions). A site that declares none may use none.

**Rules** (`StaticRule`): a site's preset adds rules to the static checks. Its config names it,
`preset: "@statewalker/site-preset"`; the checks import the preset from the project's dependencies
(or take it from the `presets` a host passes) and run its rules over the pages and the config,
reading through the project's FilesApi, sources mounted under `sources/<name>/` included.

**Runtime checks** (`site-checks runtime <dir>`, where `<dir>` holds the built site and its
`build.json`). A static server applies the site's `_headers` as the httpeers host does (every
matching rule in file order, a header set twice joined with `, `, `! Name` removals, `:name` and
`:splat` filled in), and Chromium opens each page:

- it loads with no failed cell, no page or console error and nothing fetched off-origin (the
  statistics hosts are stubbed: nothing leaves the machine), with one root per live cell;
- the title and the canonical link name the page;
- each input whose cell feeds another cell changes that cell when changed;
- each React cell (`jsx`, `tsx`) with a button shows something else after a click;
- charts have a size and tables have rows;
- a statistics script on the page is requested, and clicking the first `data-umami-event`
  element and the first element of each kind the theme records (a `data-demo` element, a snippet's
  copy button, an npm, a GitHub and another outbound link; links kept from navigating) sends
  exactly one event of its name. The stubbed host answers the script request with a stand-in for
  Umami's tracker (`FAKE_UMAMI`: `umami.track`, `data-umami-event`, a visit on load, Umami's
  `/api/send` body) and records what reaches it (`OpenedPage.events`);
- the CSP holds: no `securitypolicyviolation`;
- in dark mode the page still runs and its colours change;
- at 390 px wide the page does not scroll sideways;
- when the site has them: `sitemap.xml` lists every page, `robots.txt` points at the sitemap and
  each `_redirects` line names a source and a target.

Add statistics hosts with `--statistics-host <host>`. `stats.statewalker.com` and
`stats.httpeers.net` are allowed by default. Check only some pages with `--page <slug>`.

## In a project's CI

Pin the version, so a new release of the checks cannot fail a pull request on its own:

```yaml
# .github/workflows/site.yml
name: site
on: [pull_request]
jobs:
  site:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: 24 }
      - run: pnpm dlx @statewalker/site-checks@0.1.0 site
```

The runtime checks need a built site and a Chromium. `install-browser` installs the build that the
package's own Playwright drives, so the two always match:

```yaml
      - run: pnpm dlx @statewalker/site-checks@0.1.0 install-browser
      - run: pnpm dlx @statewalker/site-generator@0.1.0 build . --out dist
      - run: pnpm dlx @statewalker/site-checks@0.1.0 runtime dist
```

`site-checks <dir>` with no subcommand picks the runtime checks when `<dir>` holds `build.json`,
and the static checks otherwise.

## As a library

```ts
import { checkSource } from "@statewalker/site-checks"; // static, FilesApi in: Node or browser
import { checkBuiltSite } from "@statewalker/site-checks/runtime"; // Node + Playwright
import { checkProject } from "@statewalker/site-checks/node"; // static, a folder on disk

const problems = await checkSource({ files, config }); // [{ page, message }]
const { checks, problems } = await checkBuiltSite({ dir: "dist" });
```

`checkSource` imports nothing from Node. `site-generator build` passes it to `generate({ check })`,
so a broken project stops before anything is built.

## Tests

- `pnpm test`: the static checks over the prototype fixture and its broken variants, a browser
  bundle with no `node:*` import, and `pnpm dlx` of the packed package from a temporary project
  (needs the npm registry).
- `pnpm test:browser`: builds the fixture with `site-generator build`, then the runtime checks
  pass on it and fail on broken copies, the prototype's browser checks
  (`protos/site-generator/test/verify.ts`) run, and `pnpm dlx site-checks runtime` runs on it. A
  prototype check that needs a feature not built yet is skipped and names its ticket (none is
  left); `ALL=1` runs such checks too.
