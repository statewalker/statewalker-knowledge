---
title: Live cells
description: Observable cells in a Starlight page, with npm packages and local TypeScript modules.
---

A fence marked `cell` runs in the page. Cells share one reactive namespace: change the
slider and every cell that reads `n` runs again.

```js cell echo
const n = view(Inputs.range([5, 200], { label: "Points", value: 40, step: 1 }));
```

## An npm package (d3) and a local module

`lib/chart.ts` is the site's own code, compiled by Vite; `d3` comes from the site's
`node_modules`.

```js cell echo
import * as d3 from "npm:d3";
import { scatter } from "../../lib/chart.ts";

const points = d3.range(n).map((i) => ({ x: i, y: Math.sin(i / 6) * 40 + d3.randomNormal(0, 6)() }));
display(scatter(points, { width: 640, height: 240 }));
```

## A TypeScript cell

```ts cell echo
import { summarize } from "../../lib/stats.ts";
const stats: Record<string, number> = summarize(points.map((p) => p.y));
```

A cell that is one expression shows its value (here an object, in the inspector):

```js cell echo
stats
```

Prose can read cells too, as in Observable Framework: there are ${n} points, with a mean
of ${stats.mean}.

## A React component (TSX)

```tsx cell echo
import { Counter } from "../../lib/counter.tsx";
```

```tsx cell echo
<Counter start={n} label="Clicks since the slider moved" />
```

## Static code stays static

A fence without `cell` is only shown:

```js
const n = 42; // not run
```
