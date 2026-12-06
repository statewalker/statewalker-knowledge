# @statewalker/site-astro

Builds a project's site folder into a static site with [Astro](https://astro.build) and
[Starlight](https://starlight.astro.build), under the site's own design.

```sh
sw-site dev site/                 # serve with live reload
sw-site build site/               # write site/dist
sw-site build site/ --design base # the same content under the kit's base design
sw-site preview site/             # serve site/dist
```

A site folder holds content only. It is never an Astro project: the kit is the one Astro project
every site is built with, and the folder is its input.

```
site/
  site.json            title, nav, locales, repository, design
  content/**/*.md      pages; content/<lang>/ for translations
  i18n/<lang>.json     the site's UI strings (optional)
  public/              files served as they are (optional)
  design/              the site's own design (optional; else the kit's base design)
```

Decided in statewalker-root's ADR `subjects/sites/adr/2026-12-05-astro-starlight-observable-cells.md`;
planned in [statewalker-root#564](https://github.com/statewalker/statewalker-root/issues/564).
Observable cells, repository files, page generators and `sw-site check` come with the spec's
next tickets.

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

Unknown fields are refused, and every error names the field (`nav[1].items[0].page`).

A page's front matter says what it is, never how it looks: Starlight's fields plus
`kind: landing` (a splash page with a hero from `title`, `tagline`, `cta` and `links`). A page
without a `title` takes its first `# heading`.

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

await buildSite({ siteDir: "site", outDir: "out" });
```

The kit's Astro project (`project/`) reads the site from `SITE_DIR`, which these functions set:
run one site per process at a time.
