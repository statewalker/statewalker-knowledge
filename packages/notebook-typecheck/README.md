# @statewalker/notebook-typecheck

Type checks the live cells of notebook pages against the project's own workspace packages. Check
mode runs it (`site-generator check`); a type error fails the check at its Markdown line:

```
✗ site/pages/guide/getting-started.md: type error (line 27:31): TS2345 Argument of type 'number' is not assignable to parameter of type 'string'.
```

```ts
import { typecheckProject } from "@statewalker/notebook-typecheck";

const problems = typecheckProject({
  project: "/path/to/project", // holds site/
  config: { packages: { "@demo/greeter": "packages/greeter/src/index.ts" } },
});
```

A page's `ts` and `tsx` cells are checked as one module, the way the notebook runs them: each
cell sees every other cell's names, whatever their order. Names from `js` and `jsx` cells and the
notebook built-ins (`display`, `view`, `Inputs`, `html`…) are typed loosely. Imports resolve as the
page's do: the config's `packages` to their sources, `@site/*` to the site's folder, anything else
from the project's `node_modules` (React's types from this package's own).

TypeScript is pinned to 6.0.3 (`catalog:typecheck`): the check needs the compiler API over virtual
files, which TypeScript 7 does not ship as a stable API yet
(statewalker-root `subjects/sites/research/notebook-cell-validation.md`).
