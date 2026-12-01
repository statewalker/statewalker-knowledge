---
title: Demo project
description: A demo site built from a site/ folder by the generic site generator.
tags: [demo, site-generator]
---

# Demo project

This site was generated from the `site/` folder of a Git repository. Every page is a **notebook page**: Markdown with live cells that run in your browser.

- [Getting started](/guide/getting-started/): install the package and call it, with snippets cut from tested source.
- [Live cells](/guide/live-cells/): reactive `js`, `ts`, `jsx` and `tsx` cells, the theme's components and a site component.
- [Data](/guide/data/): a CSV file and a build-time data loader, charted and tabulated.

```js
const now = Generators.now();
```

```js
html`<p class="text-sm text-muted-foreground">Page alive for <b data-testid="alive">${Math.floor((now - performance.timeOrigin) / 1000)}</b> s.</p>`
```
