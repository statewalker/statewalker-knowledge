# Inputs

Each widget the kit draws itself, and what it gives the cells.

```js cell
const clicks = view(Inputs.button("Click me", { label: "Clicks" }));
```

```js cell
const step = view(Inputs.button([["Up", (v) => v + 1], ["Down", (v) => v - 1]], { value: 0, label: "Step" }));
```

```js cell
const on = view(Inputs.toggle({ label: "Enabled", value: true }));
```

```js cell
const colors = view(Inputs.checkbox(["red", "green", "blue"], { label: "Colors", value: ["green"] }));
```

```js cell
const size = view(Inputs.radio(new Map([["Small", 1], ["Medium", 2], ["Large", 3]]), { label: "Size", key: "Medium" }));
```

A widget the kit does not draw yet: Observable's own, with its submit button.

```js cell
const note = view(Inputs.textarea({ label: "Note", submit: true }));
```

```js cell
display(html`<p class="state">clicks ${clicks} step ${step} on ${on} colors ${colors.join(",")} size ${size}</p>`);
```
