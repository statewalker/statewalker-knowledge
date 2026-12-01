# @statewalker/site-api-reference

API reference pages for project sites. A package's exported types, read by TypeDoc, become page
models: the package README first, then one page per exported class, interface, type, enum,
function, variable and namespace, with signatures, comments and links between the pages.

```ts
import { apiPages } from "@statewalker/site-api-reference";
import { runTypedoc } from "@statewalker/site-api-reference/typedoc"; // Node only

const pages = apiPages(await runTypedoc("packages/vcs-core"), { base: "api/vcs-core" });
// [{ slug: "api/vcs-core", kind: "package", title, html }, { slug: "api/vcs-core/...", ... }]
```

`apiPages()` is isomorphic (no Node import), so the site generator runs it in a browser tab too;
it takes any TypeDoc JSON (`typedoc --json`). `runTypedoc()` runs TypeDoc over one package folder:
entry points from its `exports` map (the `source` condition first), its `tsconfig.build.json` or
`tsconfig.json`, its README. A package that does not type-check fails.

TypeDoc 0.28 supports TypeScript up to 6.0 and the projects use TypeScript 7, so this package
depends on its own `typescript@6.0.3` (the `typedoc` catalog in `pnpm-workspace.yaml`), never the
projects' (statewalker-root `subjects/sites/research/api-reference-generation.md`).

## Tests

`pnpm test` runs TypeDoc over a fixture package written to a temporary folder.
