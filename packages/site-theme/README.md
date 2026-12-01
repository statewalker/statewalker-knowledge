# @statewalker/site-theme

The site kit's default theme: React components rendered to static HTML with `react-dom/server`,
and a token stylesheet (`src/theme.css`) with light and dark values. `@statewalker/site-generator`
reads this package's files through a FilesApi, so it ships its sources. Private until the kit's
first release.

- `Layout`: the page shell (head with SEO tags, header, navigation, body HTML, footer).
- `ui/button`: `Button` and `Card`, for site components and `jsx` cells.
- `theme.css`: `:root` and `.dark` tokens, mapped to Tailwind colours with `@theme inline`. A site
  overrides the tokens with its own stylesheet (`themeOverride` in `site.config.ts`).
