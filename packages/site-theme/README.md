# @statewalker/site-theme

The site kit's default theme: React components rendered to static HTML with `react-dom/server`,
and a token stylesheet (`src/theme.css`) with light and dark values. `@statewalker/site-generator`
reads this package's files through a FilesApi, so it ships its sources. Private until the kit's
first release.

- `Layout`: the page shell (head with SEO tags, header, navigation, body HTML, footer).
- `tags`: `TagChips` (under a page, linking to `/tags/<tag>/`), `TagIndex` and `TagPage`, the
  generated tag pages' content; `client/tag-filter` filters the tag index as the visitor types.
- `Layout` renders one inline script (`COLOR_SCHEME_SCRIPT`); the generator allows it in the CSP
  by its hash, so any other inline script a theme adds is hashed the same way.
- `ui/button`: `Button` and `Card`, for site components and `jsx` cells.
- `theme.css`: `:root` and `.dark` tokens, mapped to Tailwind colours with `@theme inline`. A site
  overrides the tokens with its own stylesheet (`themeOverride` in `site.config.ts`).
