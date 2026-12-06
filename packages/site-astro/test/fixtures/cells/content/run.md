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
