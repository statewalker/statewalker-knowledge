# @statewalker/site-theme

The site kit's default theme: React components rendered to static HTML with `react-dom/server`,
and a token stylesheet (`src/theme.css`) with light and dark values. `@statewalker/site-generator`
reads this package's files through a FilesApi, so it ships its sources. Private until the kit's
first release.

- `Layout`: the page shell (head with SEO tags, header, navigation, body HTML, footer). The footer
  links `site.privacy`; `site.statistics` adds the Umami script (`defer`, `data-website-id`,
  `data-domains`), which the generator leaves out of preview builds.
- `client/site`: the script every page loads. It adds a copy button to each snippet
  (`client/snippet-copy`) and, while the page has a statistics script, records clicks through
  `window.umami.track` (`client/statistics`): `npm-click` (`package`), `github-click` (`repo`),
  `demo-launch` (`demo`, from a `data-demo="<name>"` element), `snippet-copy` (`file`) and
  `outbound-link` (`url`). Elements inside `data-umami-event` are left to Umami, so an author's own
  events (`data-umami-event="name"`, `data-umami-event-<prop>`) are counted once.
- `tags`: `TagChips` (under a page, linking to `/tags/<tag>/`), `TagIndex` and `TagPage`, the
  generated tag pages' content; `client/tag-filter` filters the tag index as the visitor types.
- `Layout` renders one inline script (`COLOR_SCHEME_SCRIPT`); the generator allows it in the CSP
  by its hash, so any other inline script a theme adds is hashed the same way.
- `ui/button`: `Button` and `Card`, for site components and `jsx` cells.
- `theme.css`: `:root` and `.dark` tokens, mapped to Tailwind colours with `@theme inline`. A site
  overrides the tokens with its own stylesheet (`themeOverride` in `site.config.ts`).
