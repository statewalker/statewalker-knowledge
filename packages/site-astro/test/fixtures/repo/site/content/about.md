# About

The site's own page, beside the repository's: see [the guide](../../docs/guide.md).

The shapes, as the repository holds them:

```ts src="packages/shapes/src/shapes.ts"
```

A cell importing a module by a name `site.json` aliases:

```js cell
import { runtimeName } from "shapes:runtime";
display(runtimeName);
```
