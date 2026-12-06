# Live cells

An input drives the cells below it.

```js cell
const size = view(Inputs.range([1, 10], { value: 3, step: 1, label: "Size" }));
```

```js cell echo
import * as d3 from "npm:d3";
const total = d3.sum(d3.range(size + 1));
display(html`<p class="total">total ${total}</p>`);
```

The size is ${size} and the sum is ${ { value: total }.value }.

```tsx cell
import { Counter } from "@site/lib/counter.tsx";
display(<Counter start={size} />);
```

```ts cell
import { squareInWorker } from "../lib/square.ts";
const squared: number = await squareInWorker(size);
display(html`<p class="squared">squared ${squared}</p>`);
```
