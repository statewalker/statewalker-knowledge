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

`createStatewalkerPreset({ rootGlossary })` reads it elsewhere. The preset's default tokens are
`@statewalker/site-preset/tokens.css` (`preset.tokens`): the site theme's token names with
statewalker's values, light and dark.
