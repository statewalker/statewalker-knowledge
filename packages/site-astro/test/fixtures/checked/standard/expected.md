# Expected errors

A page whose code logs an error and throws on purpose: the site's check module expects both.

```js cell
console.error("logged, expected on purpose");
setTimeout(() => {
  throw new Error("thrown, expected on purpose");
}, 0);
display("done");
```
