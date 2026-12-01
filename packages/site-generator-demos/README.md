# @statewalker/site-generator-demos

The demos runner of the site generator, for Node only: demo toolchains (installs, builds, tests)
stay out of the isomorphic core. Private until the kit's first release.

```ts
import { passingDemos, runDemos } from "@statewalker/site-generator-demos";

const { results, status } = await runDemos({
  site: "httpeers",
  project, // the project (the folder that holds site/) as a FilesApi, at the commit built
  commit,
  demos: config.demos, // site.config.ts's demos, checked here
  allowedDomains: ["demo.httpeers.com"], // the site's demo domains from sites.json
  outDir: "demos-dist",
  workDir: "/var/cache/demos",
});
const listed = passingDemos(status); // what the site's demos index shows
```

For each demo the project is copied to disk (without `node_modules/` and `.git/`), then its
`install`, `build` and `test` run through `sh -c` in its `dir` with the environment of
`demoEnvironment`: `PATH`, a home and temporary folder under `workDir`, `CI=true`, `LANG` and the
demo's declared `env`, and nothing else, so a token or the publishing key in the runner's
environment never reaches the project's code. A declared variable whose name looks like a secret
is refused.

A demo whose test passes is published whole to `<outDir>/<domain>/` (with its `headers` as
`_headers`; outputs holding a symbolic link are refused). A failing one keeps its last passing
folder. `<outDir>/_status/<site>.json` holds each demo's verdict, the hash of its declaration and
of the files under its `paths`, and what its folder holds. A demo whose hash did not change is
skipped unless `force` is set. The site generator's CLI wires this as `site-generator demos`.
