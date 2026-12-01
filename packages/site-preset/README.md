# @statewalker/site-preset

statewalker's rules for project sites. A site follows them by naming the preset in its config:

```ts
// site/site.config.ts
export default defineSite({
  title: "httpeers",
  description: "P2P HTTP over WebRTC",
  preset: "@statewalker/site-preset",
  tags: { guide: "How to use it.", concepts: "The ideas behind it." },
  // ...
});
```

`@statewalker/site-checks` runs the rules with its static checks, through its `StaticRule`
interface (`site-generator check` and `site-generator build` pass them):

- **Required sections**: Home, Getting started, Concepts, Architecture, API reference and Glossary.
  A section is there when a page's slug, or its last segment, is `getting-started`, `concepts`,
  `architecture`, `api`/`api-reference` or `glossary` (repository files rendered as pages count, and
  the config's `api` packages give the API reference), or when a nav entry carries its title.
- **Described tags**: the config declares its tag vocabulary as a map of name to description.
  Pages without a description already fail the built-in checks.
- **Glossary lint**: no project glossary (the repository file rendered as `glossary`, or a
  `glossary` page) defines a term of the root glossary (`**Term**: …`, compared without case);
  it links to the root glossary instead.

The root glossary is read through the site's sources, never copied into the site:
statewalker-root is mounted as the source `root`, so the rule reads `sources/root/GLOSSARY.md`.

```sh
site-generator check . --source root=../statewalker-root
```

`createStatewalkerPreset({ rootGlossary })` reads it elsewhere.

When the site generator builds a site naming the preset (the host passes it in `generate`'s
`presets`), the preset adds two things:

- **Default tokens**: `preset.tokensCss` (the same stylesheet as
  `@statewalker/site-preset/tokens.css`, `preset.tokens`): the site theme's token names with
  statewalker's values, light and dark, loaded after the theme and before the site's
  `themeOverride`, so the override wins.
- **Root-term links**: on every page, the first mention of each root glossary term links to its
  entry on the root glossary page, `https://statewalker.com/glossary/#term-<slug>`
  (`createStatewalkerPreset({ rootGlossaryUrl })` names another page; `termAnchor("Project site")`
  is `term-project-site`). A mention is the whole term, in any case, with any spacing between its
  words; the longest term wins (`project site` is not a mention of "Project"); plurals and other
  forms are not mentions. Text in code (`code`, `pre`), headings and links is left alone, and a
  mention inside an existing link does not count as the first. The page rendering the root
  glossary itself (the hub's `repoFiles: { "sources/root/GLOSSARY.md": "glossary" }`) links
  nothing: each definition (`**Term**:`) gets its anchor there instead, so the hub, built with
  this preset, serves the anchors the links point at. Without the root glossary, no page is
  linked.
