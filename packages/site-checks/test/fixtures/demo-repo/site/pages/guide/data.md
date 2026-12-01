---
title: Data
description: A CSV file from site/data and a build-time data loader, charted and tabulated.
tags: [guide, data]
---

# Data

`site/data/sales.csv` is a static file; cells read it with `FileAttachment`.

```js
const sales = FileAttachment("/data/sales.csv").csv({typed: true});
```

```js
const region = view(Inputs.radio(["all", "north", "south"], {label: "Region", value: "all"}));
```

```js
const rows = region === "all" ? sales : sales.filter((d) => d.region === region);
```

```js
Plot.plot({
  marginLeft: 50,
  x: {label: "month"},
  y: {grid: true, label: "amount"},
  color: {legend: true},
  marks: [Plot.barY(rows, {x: (d) => d.month.toISOString().slice(0, 7), y: "amount", fill: "region"}), Plot.ruleY([0])]
})
```

```js
Inputs.table(rows, {rows: 8})
```

`site/data/build-stats.json.ts` is a **data loader**: it ran when the site was built (in Node or in a browser tab), with the site's files and fetch only, and its result is `data/build-stats.json`.

```js
const stats = FileAttachment("/data/build-stats.json").json();
```

```js
html`<p>Built at <code data-testid="built-at">${stats.generatedAt}</code> in ${stats.runtime ?? stats.node}; fib(10) = ${stats.fib10.join(", ")}.</p>`
```
