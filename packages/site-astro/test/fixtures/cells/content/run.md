# Run on demand

Each step waits for its Run button; a later step's button runs the earlier ones first.

```js cell echo run
const first = (window.ranFirst = (window.ranFirst ?? 0) + 1);
display(html`<p class="first">first ran ${first}</p>`);
```

```js cell echo run
const second = first + 1;
display(html`<p class="second">second ${second}</p>`);
```

```js cell
display(html`<p class="after">after ${second}</p>`);
```

```js cell run
throw new Error("ran on demand");
```

An input that changes before Run: the held cell runs once, with the latest value.

```js cell
const level = view(Inputs.range([1, 9], { value: 1, step: 1 }));
```

```js cell run
window.heldRuns = [...(window.heldRuns ?? []), level];
display(html`<p class="level">level ${level}</p>`);
```
