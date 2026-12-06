# @statewalker/site-api-reference

## 0.2.0

### Minor Changes

- ab31123: What the cellb.dev pilot needed (statewalker-root#572): `site.json` `csp` takes `blob:` for
  `script-src`; Observable Inputs run under the policy (htl's handler placeholders are no inline
  handlers any more); `sw-site check` asks no privacy link of HTML files the site serves as they
  are; an API page's README links go where the README's own links go (`apiPages({ fileLink })`).
  `sw-site check` opens each page in a browser context of its own.
  `CheckContext.expect(kind, message)` lets a site's check module declare the console errors and page errors a page has on purpose.

## 0.1.0

### Minor Changes

- 1cd999d: First release: TypeDoc JSON of a package in, API reference page models out. It is built to `dist/`, so it imports from an npm install (Node strips no types under `node_modules`).
