# Fields

The kit's select, range, number and text fields, and what they give the cells.

```js cell
const fruit = view(Inputs.select(["apple", "banana", "cherry"], { label: "Fruit", value: "banana" }));
```

```js cell
const picks = view(Inputs.select(["x", "y", "z"], { label: "Picks", multiple: true, value: ["y"] }));
```

```js cell
const level = view(Inputs.range([0, 10], { label: "Level", step: 1, value: 4 }));
```

```js cell
const count = view(Inputs.number([0, 100], { label: "Count", value: 7 }));
```

```js cell
view(Inputs.number({ label: "Blank" }));
```

```js cell
const name = view(Inputs.text({ label: "Name", placeholder: "Your name", value: "Ada" }));
```

```js cell
const mail = view(Inputs.email({ label: "Email", value: "ada@example.com" }));
```

```js cell
const note = view(Inputs.textarea({ label: "Note", submit: true }));
```

```js cell
const found = view(Inputs.search(["alpha", "beta", "gamma", "alphabet"], { label: "Find" }));
```

```js cell
display(html`<p class="fields">fruit ${fruit} picks ${picks.join(",")} level ${level} count ${count} name ${name} mail ${mail} note ${note} found ${found.join(",")}</p>`);
```
