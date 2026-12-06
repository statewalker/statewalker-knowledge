# Inputs

```js cell
const go = view(Inputs.button("Go", { value: 0, reduce: (n) => n + 1 }));
```

```js cell
display(html`<output class="clicks">${go}</output>`);
```

```js cell
const blob = new Blob(["export default 42;"], { type: "text/javascript" });
const built = await import(URL.createObjectURL(blob));
display(html`<output class="built">${built.default}</output>`);
```
