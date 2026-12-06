# @statewalker/site-astro

## 0.1.1

### Patch Changes

- 9def9fe: `sw-site build` and `check` work from any folder. With `--out` outside the working directory, Astro put its server bundle in `<cwd>/.astro/` and failed to find React there, as in a CI job run from a project's checkout. The kit now builds from its own folder and writes nothing to the caller's.

## 0.1.0

### Minor Changes

- 41e3805: First release: `sw-site dev|build|check|preview <site>` builds a project's site folder (`site.json` and Markdown) with Astro and Starlight. It includes Observable cells in Markdown, page generators (an API reference from TypeDoc), the site standard (CSP, `_headers`, `_redirects`, SEO), a base design on shadcn/ui tokens, and an optional blog.

### Patch Changes

- Updated dependencies [1cd999d]
  - @statewalker/site-api-reference@0.1.0
