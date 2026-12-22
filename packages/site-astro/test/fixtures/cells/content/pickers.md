# Pickers

The kit's date, colour and file pickers, and Observable's form over the kit's widgets.

```js cell
const day = view(Inputs.date({ label: "Day", value: "2026-12-24" }));
```

```js cell
const when = view(Inputs.datetime({ label: "When", value: new Date(2026, 11, 24, 18, 30) }));
```

```js cell
const tint = view(Inputs.color({ label: "Tint", value: "#4682b4" }));
```

```js cell
const upload = view(Inputs.file({ label: "Upload", transform: (f) => f.name }));
```

```js cell
const both = view(Inputs.form({ a: Inputs.range([0, 5], { label: "A", step: 1, value: 2 }), b: Inputs.toggle({ label: "B" }) }));
```

```js cell
display(html`<p class="pickers">day ${day?.toISOString().slice(0, 10)} when ${when?.getHours()}:${when?.getMinutes()} tint ${tint} upload ${upload} a ${both.a} b ${both.b}</p>`);
```
