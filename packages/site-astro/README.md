# @statewalker/site-astro

Builds a project's site folder into a static site with [Astro](https://astro.build) and
[Starlight](https://starlight.astro.build), under the site's own design.

```sh
sw-site dev site/                 # serve with live reload
sw-site build site/               # write site/dist
sw-site build site/ --design base # the same content under the kit's base design
sw-site preview site/             # serve site/dist
sw-site check site/               # build, then open every page in Chromium; exit 1 on a problem
```

A site folder holds content only. It is never an Astro project: the kit is the one Astro project
every site is built with, and the folder is its input.

```
site/
  site.json            title, nav, locales, repository, design
  content/**/*.md      pages, with live cells; content/<lang>/ for translations
  lib/                 the site's own code that cells import (`@site/lib/...`)
  package.json         the npm packages cells import (installed by the kit when missing)
  i18n/<lang>.json     the site's UI strings (optional)
  public/              files served as they are (optional)
  design/              the site's own design (optional; else the kit's base design)
```

Decided in statewalker-root's ADR `subjects/sites/adr/2026-12-05-astro-starlight-observable-cells.md`;
planned in [statewalker-root#564](https://github.com/statewalker/statewalker-root/issues/564).
Repository files and page generators come with the spec's next tickets.

## `site.json`

```json
{
  "title": "StateWalker VCS",
  "description": "A git-compatible VCS in TypeScript",
  "url": "https://vcs.statewalker.com",
  "repo": "statewalker/webrun-vcs",
  "nav": [
    { "page": "" },
    {
      "label": "Guides",
      "items": [
        { "page": "guides/start", "badge": { "text": "new", "variant": "tip" } },
        { "link": "https://github.com/statewalker", "label": "GitHub" }
      ]
    },
    { "label": "Reference", "dir": "reference", "collapsed": true }
  ],
  "locales": { "root": { "label": "English", "lang": "en" }, "fr": { "label": "Français" } }
}
```

| Field | What it is |
|---|---|
| `title` | the site's name (required) |
| `description`, `url` | the default description and the public URL (canonical links, sitemap) |
| `repo` | `owner/name` on GitHub: the header's link and the pages' edit links |
| `branch`, `sitePath` | where edit links point: the branch (default `main`) and the site folder's path in the repository (default `site`) |
| `nav` | the sidebar: `{ page }` (a file of `content/` without its extension, `""` for home; `label` and `badge` optional), `{ link, label }`, `{ label, items, collapsed }`, `{ label, dir, collapsed }` (every page of a folder: `index` first, then by name) |
| `locales`, `defaultLocale` | Starlight's locales: `root` is the language at the root of `content/` |
| `design` | the design folder or module, relative to the site folder (default `design/`) |
| `check` | a module, relative to the site folder, that `sw-site check` calls on every page (see [Checking a site](#checking-a-site)) |

Unknown fields are refused, and every error names the field (`nav[1].items[0].page`).

A page's front matter says what it is, never how it looks: Starlight's fields plus
`kind: landing` (a splash page with a hero from `title`, `tagline`, `cta` and `links`). A page
without a `title` takes its first `# heading`.

## Cells

A fence whose info string has `cell` runs in the page with Observable's semantics
([notebook-kit](https://observablehq.com/notebook-kit/)): a declaration becomes a value other
cells read, an unbound name an input, and a cell runs again when its inputs change. Every other
fence stays static code.

````md
```js cell
const size = view(Inputs.range([1, 10], { value: 3, step: 1 }));
```

```ts cell echo
import * as d3 from "npm:d3";
import { squareInWorker } from "@site/lib/square.ts";
const squared: number = await squareInWorker(size);
display(html`<p>${d3.format(",")(squared)}</p>`);
```

The size is ${size}.
````

- `js cell`, `ts cell`, `tsx cell` (JSX through React); `echo` also shows the source, `hidden`
  hides the output.
- `${expr}` in prose is an inline cell. The expression may hold `}` (objects, strings, template
  literals, comments), but not Markdown syntax: `*`, `_` and `[` are read as Markdown first, so
  keep such expressions in a cell.
- Imports: npm packages from the site's `package.json` (`npm:d3` or `d3`), else the kit's own
  (d3, Plot, Inputs, htl, React); the site's code by a relative path or `@site/...`; TS and TSX
  compiled by Vite. Notebook-kit's standard library is served from the installed packages, never
  from a CDN. Cells may start module Workers (`new Worker(new URL(...), { type: "module" })`).
- Errors show in place and in the console. Each page's cells are one module that keeps every
  cell on its Markdown line, so in `sw-site dev` an error's stack names the page and line
  (`content/guide.md.js:7`); a source map maps it in devtools and in builds.

## Checking a site

`sw-site check site/` builds the site, then:

- checks every `<a href>` that stays on the site: the page or file it names must exist, and so
  must its `#anchor`;
- serves the build on a local port and opens every page in Chromium, waits for its cells, then
  runs the site's own `check` module, if `site.json` names one.

It reports these problems:

| Kind | What happened |
|---|---|
| `broken-link`, `missing-anchor` | a link to a page, file or anchor the build did not write |
| `cell` | a cell failed (`content/guide.md:12: Error: ...`, the line of the cell's first source line) |
| `console` | a `console.error` that is not a cell's own error |
| `page-error` | an uncaught error, or a page that did not open |
| `outside-request` | a request that leaves the site (refused, so the check never needs a network) |
| `failed-request` | a request to the site that failed or answered 400 or more |
| `check-hook` | the site's `check` module threw on the page |

It prints one line per problem (`/guide/ cell: content/guide.md:12: Error: boom`) and exits 1
if there is any. `--report <file>` writes the report as JSON:
`{ ok, pages: ["/", ...], problems: [{ page, kind, message }] }`. `--no-build` checks what
`--out` already holds, and `--timeout <ms>` bounds each page (default 30 s).

A site's `check` module does what its pages ask a reader to do, such as pressing Run buttons.
Its default export gets the open page ([Playwright](https://playwright.dev)'s `Page`), its path
and its URL, once the cells ran. A throw fails the page. Errors and requests during its actions
are reported like the page's own.

```ts
// site/lib/check.ts
import type { CheckContext } from "@statewalker/site-astro/check";

export default async function check({ page, path }: CheckContext) {
  for (const button of await page.locator("button.run").all()) await button.click();
}
```

The module runs in Node (a `.ts` file has its types stripped). Chromium comes from Playwright:
`npx playwright install chromium` once per machine; CI runs
`playwright install --with-deps chromium`.

## Designs

A design is a module whose default export is a Starlight plugin, or a function returning one. It
sets CSS (`customCss`), component and layout overrides (`components`) and the code theme
(`expressiveCode`), and never reads content. Paths it gives must be absolute
(`new URL("./theme.css", import.meta.url).pathname`).

```ts
// site/design/index.ts
import type { StarlightPlugin } from "@astrojs/starlight/types";

export default function design(): StarlightPlugin {
  return {
    name: "vcs-design",
    hooks: {
      "config:setup"({ config, updateConfig }) {
        updateConfig({
          customCss: [...(config.customCss ?? []), new URL("./theme.css", import.meta.url).pathname],
          components: { Footer: new URL("./Footer.astro", import.meta.url).pathname },
        });
      },
    },
  };
}
```

A design may override any component except `MarkdownContent`, which the kit keeps for the page's
cells: the build refuses a design that does. Each design gets its own Astro cache
(`<site>/.cache/astro-<design>`), since rendered Markdown holds the design's code theme.

## Programmatic use

```ts
import { buildSite, devSite, readSiteConfig } from "@statewalker/site-astro";
import { checkSite } from "@statewalker/site-astro/check";

await buildSite({ siteDir: "site", outDir: "out" });
const report = await checkSite({ siteDir: "site", outDir: "out", build: false });
```

The kit's Astro project (`project/`) reads the site from `SITE_DIR`, which these functions set:
run one site per process at a time.
