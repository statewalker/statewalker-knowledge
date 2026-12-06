# Live

## Setup

```js cell
const start = 2;
```

```js cell
const button = html`<button type="button" class="more">more</button>`;
let n = start;
button.onclick = () => (button.dataset.n = String(++n));
display(button);
```

Twice the start is ${start * 2}.
