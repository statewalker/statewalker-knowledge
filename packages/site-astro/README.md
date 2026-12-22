# @statewalker/site-astro

Builds a project's site folder into a static site with [Astro](https://astro.build) and
[Starlight](https://starlight.astro.build), under the site's own design.

```sh
sw-site dev site/                 # serve with live reload
sw-site build site/               # write site/dist
sw-site build site/ --design base # the same content under the kit's base design
sw-site preview site/             # serve site/dist
sw-site check site/               # build, then open every page in Chromium; exit 1 on a problem
sw-site build site/ --preview     # a pull request's preview: noindex, no statistics
```

Run it without installing anything (Node 22.18 or later: a site's TypeScript generators and design
load with Node's type stripping), or add it to the project:

```sh
pnpm dlx @statewalker/site-astro@0 build site/
pnpm add -D @statewalker/site-astro      # then: pnpm sw-site build site/
```

A site's own modules (its generators, its design) import the kit as `@statewalker/site-astro`
and get the copy that runs them, installed in the project or not.

A site folder holds content only. It is never an Astro project: the kit is the one Astro project
every site is built with, and the folder is its input.

```
site/
  site.json            title, nav, locales, repository, repository files, generators, design
  content/**/*.md      pages, with live cells; content/<lang>/ for translations
  lib/                 the site's own code that cells import (`@site/lib/...`), its generators
  package.json         the npm packages cells import (installed by the kit when missing)
  i18n/<lang>.json     the site's UI strings (optional)
  public/              files served as they are (optional)
  design/              the site's own design (optional; else the kit's base design)
```

Decided in statewalker-root's ADR `subjects/sites/adr/2026-12-05-astro-starlight-observable-cells.md`;
planned in [statewalker-root#564](https://github.com/statewalker/statewalker-root/issues/564).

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
| `nav` | the sidebar: `{ page }` (a file of `content/` without its extension, `""` for home; `label` and `badge` optional), `{ link, label }`, `{ label, items, collapsed }`, `{ label, dir, collapsed }` (every page of a folder: `index` first, then by name), `{ generated: "<key>" }` (the entries a generator returned under that key; a key none returned fails the build) |
| `locales`, `defaultLocale` | Starlight's locales: `root` is the language at the root of `content/` |
| `repoRoot` | the repository the site documents, relative to the site folder (default `..`) |
| `files` | repository files rendered in place: `{ "README.md": "", "GLOSSARY.md": "glossary" }` (path in the repository → page) |
| `sources` | folders of repository Markdown: `[{ "base": "packages", "pattern": "*/README.md", "prefix": "packages" }]` |
| `generators` | page generator modules, relative to the site folder, run in order before every build and `dev` |
| `aliases` | modules the cells import by a name no package has: `{ "cloudflare:workers": "lib/workers.ts" }` (the exact specifier → a module relative to the site folder) |
| `design` | the design folder or module, relative to the site folder (default `design/`) |
| `check` | a module, relative to the site folder, that `sw-site check` calls on every page (see [Checking a site](#checking-a-site)) |
| `image` | the site's social card: a file of `public/` (`card.png`) or an absolute URL |
| `analytics` | cookieless statistics from Umami: `{ "websiteId": "<id>" }`; `src` is the script's https URL (default `https://stats.statewalker.com/script.js`) |
| `privacy` | the privacy page every footer links to, a URL or a site path; required with `analytics` |
| `redirects` | `{ "/old/": "/new/", "/v1/*": { "to": "/v2/:splat", "status": 302 } }`, written to `_redirects` (301 by default). The host applies them before any file: a redirect whose pattern covers a built file or page wins over it |
| `headers` | headers by path pattern, `{ "/downloads/*": { "Content-Disposition": "attachment" } }`, written to `_headers` after the kit's |
| `csp` | sources the Content Security Policy adds, by directive: `{ "img-src": ["https://images.example.org"] }` (see [The site standard](#the-site-standard)) |
| `blog` | a blog over the posts in `content/<prefix>/`: `{ "prefix", "title", "authors", "postCount", "recentPostCount" }`, every field optional (see [A blog](#a-blog)) |
| `llms` | `false` writes no `llms.txt` and `llms-full.txt`; `{ "sections": [...] }` adds sections of links to `llms.txt` (see [For agents](#for-agents-llmstxt)) |

Unknown fields are refused, and every error names the field (`nav[1].items[0].page`).

A page's front matter says what it is, never how it looks: Starlight's fields plus
`kind: landing` (a splash page with a hero from `title`, `tagline`, `cta` and `links`) and
`agentSummary` (what `llms.txt` says of the page instead of its `description`). A page without a
`title` takes its first `# heading`.

## A blog

`blog` in `site.json` adds [starlight-blog](https://github.com/HiDeoo/starlight-blog) to the
site: a post list, tag and author pages, recent posts in the blog's sidebar, a link in the header
and, with the site's `url`, an RSS feed at `<prefix>/rss.xml` whose items carry each post's full
content.

```json
"blog": {
  "title": "StateWalker Blog",
  "authors": { "ada": { "name": "Ada Lovelace", "url": "https://example.com/ada" } },
  "postCount": 10
}
```

A post is a plain Markdown page under `content/<prefix>/` (default `blog`) with a `date`:

```md
---
title: Cells in a post
date: 2026-12-06
authors: ada
tags: [cells, kit]
excerpt: What the post list shows instead of the whole post.
---
```

Front matter also takes starlight-blog's `cover` and `featured`. Cells run on a post's page as on
any other: the kit's `MarkdownContent` renders starlight-blog's date, authors, tags and previous
and next links around the content (starlight-blog logs that it keeps the kit's override). Feeds
run no cells, so a post's feed item carries each cell's code instead; a post should read well
without its cells running. The blog's pages get starlight-blog's structured data (`Blog`,
`BlogPosting`) in place of the kit's.

Removing `blog` removes only the blog's routes (`<prefix>/`, its tags, authors and feed); the
posts stay pages of the site.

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
  hides the output, `run` holds the cell until the reader presses its Run button (shown between
  the code and the output). A held cell's button also releases every held cell above it, and the
  cells reading a held cell wait with it, so a page of steps runs from any step's button.
  `sw-site check` presses the page's last Run button before it looks at the cells. A `run` cell
  is not a generator (no `yield`).
- `${expr}` in prose is an inline cell. The expression may hold `}` (objects, strings, template
  literals, comments), but not Markdown syntax: `*`, `_` and `[` are read as Markdown first, so
  keep such expressions in a cell.
- Imports: npm packages from the site's `package.json` (`npm:d3` or `d3`), else the kit's own
  (d3, Plot, Inputs, htl, React); the site's code by a relative path or `@site/...`; TS and TSX
  compiled by Vite. Notebook-kit's standard library is served from the installed packages, never
  from a CDN. Cells may start module Workers (`new Worker(new URL(...), { type: "module" })`).
  htl, under Inputs, sets event handlers as element properties, so Inputs run under the site's
  policy, which refuses inline handlers.
- `Inputs` is [Observable Inputs](https://github.com/observablehq/inputs)' API. The kit draws
  `button`, `toggle`, `checkbox`, `radio`, `select`, `range`, `number`, `text` (and `email`,
  `tel`, `url`, `password`), `textarea`, `search`, `table`, `date`, `datetime`, `color` and
  `file` itself, from native controls styled as shadcn/ui draws them, in the design's colors:
  shadcn's variables (`--primary`, `--input`, `--ring`, `--radius`, `--muted`), else
  Starlight's. `toggle` is a switch (`role="switch"`); a group of buttons, checkboxes or radios
  is named by its `label`, and a range's slider by its label too; a table's boxes are named
  ("Select all rows", "Select row <n>") and its headers are buttons that sort, with
  `aria-sort`. A design restyles them through `.sw-input`. `form`, `bind` and `input`, which
  draw nothing of their own, are Observable's and work with the kit's widgets
  ([statewalker-root#601](https://github.com/statewalker/statewalker-root/issues/601)).
- Errors show in place and in the console. Each page's cells are one module that keeps every
  cell on its Markdown line, so in `sw-site dev` an error's stack names the page and line
  (`content/guide.md.js:7`); a source map maps it in devtools and in builds.

## Tables

A Markdown table with a header reads on every screen, whatever the design. Below 40rem each row
becomes a bordered block, each cell under its column's header (the kit labels every body cell
with its header, `data-label`). From 64rem the table fits the column, cells wrap between words,
and the header row sticks below the top bar while the table's body is in view. In between, and
for a table without header text, it keeps Starlight's layout: a box that scrolls sideways, which
a keyboard can reach (`tabindex="0"`).

## Repository files

`files` and `sources` render Markdown that lives elsewhere in the repository, in place: it is
never copied into the site folder. A `README.md` or `index.md` is its folder's page
(`packages/vcs-core/README.md` under the prefix `packages` is `/packages/vcs-core/`).
Every page, wherever it comes from, works the same way:
- a page without a `title` takes its first `# heading`;
- Starlight's asides (`:::note`) and heading anchors work;
- cells run;
- its edit link opens the file where it lies.

Links are written for the repository and work on the site. A relative link (`docs/guide.md#install`,
`../README.md`, `../packages/core`) goes to the page its target became. If the target is no page,
the link goes to the file on GitHub when `repo` is set. Absolute paths and URLs stay as written.

Two files that would be one page fail the build, naming both.

A static fence with `src="<path in the repository>"` shows that file, titled with its path, so
the code a page shows is the code that exists. A missing file, or one outside the repository,
fails the build, naming the page:

````md
```ts src="packages/core/src/counter.ts"
```
````

Rendered Markdown is cached in `<site>/.cache/` between local builds: after editing only such a
file, remove `.cache/` to see the change (CI builds start without it).

## Page generators

A generator is a module named in `generators`. Its default export runs before every build and
`dev`. It writes:
- pages, which become ordinary pages;
- data, which the pages' cells import;
- files to serve.

It returns sidebar entries by key, which `{ "generated": "<key>" }` nav items take.

```ts
// site/lib/examples.ts
import type { GenerateContext, GenerateResult } from "@statewalker/site-astro";

export default function generate({ contentDir, dataDir, publicDir, repoRoot }: GenerateContext): GenerateResult {
  // contentDir/examples/one.md   → /examples/one/
  // dataDir/examples.json        → import examples from "@generated/data/examples.json" in a cell
  // publicDir/examples.txt       → /examples.txt
  return {
    pages: 1,
    nav: { examples: [{ label: "Examples", items: [{ page: "examples/one", badge: { text: "new" } }] }] },
  };
}
```

What they write lives in `<site>/.cache/generated/`, rebuilt on every start, never committed.
A generator's nav is checked like `site.json`'s, and two generators returning one key fail.
Modules run in Node: a `.ts` file has its types stripped.

### API reference

`apiReference()` is a ready-made generator. It writes the reference of a repository's packages
from their TypeScript exports:
- one page per package, introduced by its README, whose relative links go where they go in the
  repository's own Markdown (a page, else the file on GitHub);
- one page per exported class, interface, type, function and variable.

```ts
// site/lib/api.ts
import { apiReference } from "@statewalker/site-astro/api";

export default apiReference({ packages: ["packages/vcs-core", "packages/vcs-utils"] });
// pages /api/vcs-core/..., sidebar entries under { "generated": "api" }
```

Options:
- `base`: the path prefix (default `api`);
- `label`: the sidebar group's label (default `API`);
- `key`: the nav key (default `api`);
- `collapsed`.

TypeDoc reads each package through `@statewalker/site-api-reference`:
- entry points come from its `exports` (the `source` condition first);
- it reads the package's `tsconfig.build.json` or `tsconfig.json`;
- it runs on its own TypeScript 6, whatever the project uses;
- a package that does not type-check fails the build.

## The site standard

Every build meets the standard of
[statewalker-root#490](https://github.com/statewalker/statewalker-root/issues/490) (statistics,
SEO and privacy) without any page asking for it.

- **Head tags.** Each page has its title, description (its own, else the site's), canonical
  URL, Open Graph and Twitter tags, the social card (`image`), one `article:tag` per front-matter
  `tags` entry, and JSON-LD: a `TechArticle` in its `WebSite`, the home page being the
  `WebSite`. There is no keywords meta.
- **`sitemap-index.xml` and `robots.txt`**, which points at the sitemap. Both need `url`; a build
  without it warns.
- **`_headers`** (Netlify and Cloudflare Pages format; the httpeers `sites` app reads it) gives
  every path a Content Security Policy and the security headers (`X-Content-Type-Options`,
  `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Permissions-Policy`), Astro's bundles a
  year-long cache, then the site's own `headers`.
- **`_redirects`** from `redirects`.
- **Statistics.** With `analytics`, every page loads Umami's script (no cookies, no banner;
  with `url`, Umami counts visits on that host only, so a dev server or a copy counts none), and
  every footer links to `privacy`. A design that replaces Starlight's `Footer` renders that link
  itself: `sw-site check` fails a page without it.

The policy is strict: `default-src 'self'`. Scripts come from the site, from the statistics
host, or are inline scripts the build wrote, allowed by their hashes (computed after the build,
so a design's own inline scripts are covered too). WebAssembly may compile (`'wasm-unsafe-eval'`:
Pagefind's search, and git's SHA-1 collision detection in the cells); `eval` and `new Function`
may not. Styles may be inline, images and fonts may be `data:` URLs, workers `blob:` ones. A
site that loads something from elsewhere names its host in `csp` (`https://` or `wss://`, no
wildcard; keywords, nonces and bare schemes are refused). `script-src` also takes `blob:`, for a
site whose own code builds modules and imports them (a runtime loading a project's files). `headers` may not set the headers the
kit sets (the policy, `X-Robots-Tag` and the other security headers).

**Previews.** `sw-site build --preview` (and `check --preview`) builds a pull request's preview:
`noindex` three ways (a `robots` meta on every page, `X-Robots-Tag` in `_headers`, `Disallow: /`
in `robots.txt`) and no statistics script.

`public/` may not hold `_headers`, `_redirects` or `robots.txt`, nor `llms.txt` or
`llms-full.txt` unless `llms` is `false`: the kit writes them, and the build fails naming the
`site.json` field to use instead.

## For agents: llms.txt

Every build writes [llms.txt](https://llmstxt.org) and `llms-full.txt` at the site's root, so an
agent reads the site without its pages' HTML. Both cover the site's default language; drafts are
left out.

- **`/llms.txt`**: the site's `title` and `description`, a link to `llms-full.txt`, then one link
  per page, grouped as the `site.json` navigation groups them: its top-level pages under
  `## Pages`, each group (`items` or `dir`) under its label, each page once, where the navigation
  first names it. Each link carries the page's `agentSummary`, else its `description`, else its
  first paragraph after its title (a repository README rendered through `sources` has no front
  matter: its lead says what it is). Then the sections `llms.sections` adds, and last, under
  `## Optional` (what an agent may skip), the pages the navigation does not name. Links are
  absolute on the site's `url`, site paths without one.
- **`/llms-full.txt`**: every page's Markdown, in that order, each headed by its title, its URL
  and its summary. A cell keeps its code, and its output, which only a browser computes, is left
  out; `${…}` in prose stays as written. Relative links point at the pages they became, and a
  `src` fence holds its file.

```md
---
title: Getting started
description: Install the kit and build a first site.
agentSummary: How to install the kit, write site.json and run sw-site build.
---
```

`site.json` switches both files off with `"llms": false` (then `public/` may serve its own), or
adds sections of links after the navigation's, a site path or a URL each:

```json
"llms": {
  "sections": [
    {
      "title": "Elsewhere",
      "links": [
        { "link": "https://github.com/statewalker/webrun-vcs", "label": "Source", "description": "The repository." },
        { "link": "/guides/start/#install", "label": "Install" }
      ]
    }
  ]
}
```

`sw-site check` fails a build without either file, and each link of `llms.txt` that stays on the
site but names no page, file or anchor the build wrote.

## Checking a site

`sw-site check site/` builds the site, then:

- checks every `<a href>` that stays on the site: the page or file it names must exist, and so
  must its `#anchor`;
- serves the build on a local port as the host serves it (its `_headers`, the Content Security
  Policy included, on every answer, and its `_redirects` before any file), opens every page in Chromium, waits
  for its cells, then runs the site's own `check` module, if `site.json` names one. Each page
  opens in a browser context of its own, as a first visit: no storage, OPFS files or service
  workers another page left;
- once the page's actions ran, checks it with [axe-core](https://github.com/dequelabs/axe-core)'s
  WCAG 2.2 A and AA rules in its light and its dark color scheme, then checks it fits a 360px
  phone screen.

It reports these problems:

| Kind | What happened |
|---|---|
| `broken-link`, `missing-anchor` | a link to a page, file or anchor the build did not write |
| `cell` | a cell failed (`content/guide.md:12: Error: ...`, the line of the cell's first source line) |
| `console` | a `console.error` that is not a cell's own error |
| `csp` | the Content Security Policy refused something (`script-src refused eval at ...`) |
| `privacy` | the site has a `privacy` page and this page does not link to it (not for HTML files served from `public/` or by a generator) |
| `page-error` | an uncaught error, or a page that did not open |
| `outside-request` | a request that leaves the site (refused, so the check never needs a network); the statistics script gets an empty script instead |
| `failed-request` | a request to the site that failed or answered 400 or more |
| `check-hook` | the site's `check` module threw on the page |
| `redirected` | a `redirects` pattern covers the page, so the host never serves it (the page is not opened) |
| `a11y` | an axe rule fails: once per rule and page, with its first elements, the schemes it fails in and axe's explanation (`color-contrast (serious, dark only): ...: form > button (... contrast of 3.02 ...)`) |
| `phone-width` | the page is wider than a 360px screen, with the outermost elements past its edge that no scrolling box holds |
| `llms` | `llms.txt` or `llms-full.txt` is missing (its links are checked as `broken-link` and `missing-anchor` on `/llms.txt`) |

It prints one line per problem (`/guide/ cell: content/guide.md:12: Error: boom`) and exits 1
if there is any. `--report <file>` writes the report as JSON:
`{ ok, pages: ["/", ...], problems: [{ page, kind, message }] }`. `--no-build` checks what
`--out` already holds, `--preview` builds and checks a preview, `--no-a11y` skips the
accessibility and phone-width checks, `--timeout <ms>` bounds each page (default 30 s), and `--concurrency <n>` sets how many
pages are checked at once (default two per core, at least 4: pages mostly wait on their cells). The
axe-core version is pinned: a newer one may find more, so it moves in a release of its own. HTML
files served as they are (from `public/` or a generator) are a project's own pages and get no
accessibility check.

A site's `check` module does what its pages ask a reader to do, such as pressing a page's own
buttons (the `run` cells' Run buttons the check presses itself).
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

A page that fails on purpose (an example that aborts a worker) says so from the module:
`expect("console", /aborted its isolate/)` or `expect("page-error", "self-destruct")` (a RegExp,
or text the message contains) drops those problems for that page, and only those. A known
accessibility finding the site cannot fix yet is declared the same way, as `a11y` or
`phone-width`, best with its issue's link beside it.

The module runs in Node (a `.ts` file has its types stripped). Chromium comes from Playwright:
`npx playwright install chromium` once per machine; CI runs
`playwright install --with-deps chromium`.

## Designs

A design is a module whose default export is a Starlight plugin, or a function returning one. It
sets CSS (`customCss`), component and layout overrides (`components`) and the code theme
(`expressiveCode`), and never reads content. Paths it gives must be absolute
(`new URL("./theme.css", import.meta.url).pathname`). Its components may import Astro and
Starlight (`@astrojs/starlight/components`): they resolve to the kit's own copies, so a site
installs neither.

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

### The base design: shadcn/ui tokens

With no design, a site gets the kit's base design (`baseDesign()`): shadcn/ui's Neutral theme in
`design/tokens.css` (`--background`, `--primary`, `--border`, `--radius` ..., a `:root` block and a
`.dark` one), Starlight's own `--sl-*` colors derived from those tokens (`design/starlight.css`),
Tailwind v4 with the tokens mapped as utilities (`bg-primary`, `text-muted-foreground`,
`rounded-lg`), and the hero and previous/next links drawn with shadcn's `Button`. Starlight's
theme select also sets shadcn's `.dark` class, so both follow one choice.

To use another shadcn theme, copy its CSS from [ui.shadcn.com/themes](https://ui.shadcn.com/themes)
into the site's design folder and hand it to `baseDesign`:

```ts
// site/design/index.ts
import { baseDesign } from "@statewalker/site-astro";

export default baseDesign({ tokens: new URL("./theme.css", import.meta.url).pathname });
```

The theme replaces the tokens only; everything derived from them follows. A design that wants
more starts from `baseDesign` and adds its own CSS or components the same way.

shadcn components come from the kit, never from a site: `@statewalker/site-astro/ui/button.tsx`,
`badge.tsx`, `card.tsx` (and `utils.ts`'s `cn`). Design components render them statically (no
`client:*`), so they add no script to the page; Radix's inline `style` attributes are allowed by
the standard's `style-src 'unsafe-inline'`, and an island a design hydrates gets its inline
script hashed into the CSP like any other.

A design may override any component except `MarkdownContent`, which the kit keeps for the page's
cells: the build refuses a design that does. Each design gets its own Astro cache
(`<site>/.cache/astro-<design>`, `astro-<design>-blog` with a blog), since rendered Markdown holds
the design's code theme.

## Programmatic use

```ts
import { buildSite, devSite, readSiteConfig } from "@statewalker/site-astro";
import { checkSite } from "@statewalker/site-astro/check";

await buildSite({ siteDir: "site", outDir: "out" });
const report = await checkSite({ siteDir: "site", outDir: "out", build: false });
```

The kit's Astro project (`project/`) reads the site from `SITE_DIR`, which these functions set:
run one site per process at a time.
