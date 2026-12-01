---
title: Live cells
description: Reactive js, ts, jsx and tsx cells, with the theme's components and a site component.
tags: [guide, cells, react]
---

# Live cells

Move the slider or edit the name: every cell that depends on them reruns.

```js
const n = view(Inputs.range([1, 20], {value: 5, step: 1, label: "n"}));
```

```js
const name = view(Inputs.text({label: "Name", value: "world"}));
```

```ts
import { greet, fibonacci } from "@demo/greeter";
```

## A TypeScript cell

```ts
const greeting: string = greet(name);
display(html`<p data-testid="greeting">${greeting}</p>`);
```

## A JavaScript expression cell

```js
html`<p>The first <b>${n}</b> Fibonacci numbers: <span data-testid="fib-list">${fibonacci(n).join(", ")}</span></p>`
```

## JSX with the theme's components

```jsx
import { Card } from "@statewalker/site-theme/ui/button";
```

```jsx
<Card title={`Fibonacci number #${n}`}><span data-testid="card-value">{fibonacci(n).at(-1)}</span></Card>
```

The standard library's React, loaded on first use:

```js
html`<p data-testid="stdlib-react">React ${React.version}: ${typeof ReactDOM.createRoot}, ${typeof JSX.jsx}</p>`
```

## TSX with a site-specific component

`Counter` lives in this site's `site/components/` folder. It uses the theme's `Button` and the project's own `fibonacci`.

```tsx
import { Counter } from "@site/components/Counter";
```

```tsx
<Counter start={n} />
```

The snippet of `fibonacci` it calls:

```ts src="packages/greeter/src/index.ts#fib"
```
