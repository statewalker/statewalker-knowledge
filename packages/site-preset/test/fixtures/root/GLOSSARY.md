# Glossary

A fixture copy of part of statewalker-root's GLOSSARY.md: the tests mount it as the site's
`root` source.

**Root project**: this repository, `statewalker-root`. Holds the plan, the knowledge and the
skills; no product code. Every session starts here.
_Avoid_: umbrella (the archived repository whose tools moved here), home repo (the pattern's name).

**Project**: one repository under `github.com/statewalker` listed in `repos.json`, usually a pnpm
monorepo of several packages.
_Avoid_: repo (fine in prose about git), monorepo (says how, not what).

**Package**: one `package.json` inside a project. **Library**: a package published to npm.
**App**: a private package that runs or deploys. **Example**: a small private runnable package
showing one library feature. **Proto**: a throwaway prototype that may break.

## Project sites

**Project site**: a project's public documentation website, built from the project's own `site/`
folder (its configuration, pages, data and, optionally, its own theme override and components): its
goal, how to use it, its architecture and APIs, examples and demos.
**Hub site**: statewalker.com, the site that links every project site; it is also the showcase
site for the blocks.
_Avoid_: docs site (ambiguous with a project's `docs/` folder); hub alone (an httpeers hub is the
Node daemon of `@statewalker/httpeers-hub`).

**Site kit**: the shared packages every project site is checked and built with: the notebook
pipeline, the default site theme, the checks, the API reference generator, the site generator and
the statewalker preset of rules.
_Avoid_: site template, scaffold (nothing is copied into a site).

**Site generator**: the generic application that builds a site from the `site/` folder in a
repository; it knows nothing about statewalker.
**Site theme**: what gives a site its layout, navigation and shared components; a site names one
and may override it.
**Site registry**: the list of sites to build, each one a repository, a path and where it deploys;
the site generator reads it from a URI.
_Avoid_: site template (a theme is used, never copied).

**Notebook page**: a Markdown source of a project site, with cells, from which one page is built.
_Avoid_: notebook alone when the page is meant (a Notebook Kit document is also a notebook).

**Live cell**: a cell of a notebook page that runs in the visitor's browser and shows its result.
**Snippet**: code a page shows without running it, cut from a file the site's checks build or run,
never typed into the page.
_Avoid_: code example (say live cell or snippet).

**Demo**: a deployed app that a project site links to or embeds, showing several features together.
An **Example** (above) shown on a site is a runnable package, not a page cell.

