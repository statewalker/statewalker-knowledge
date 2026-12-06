---
"@statewalker/site-astro": patch
---

`sw-site build` and `check` work from any folder. With `--out` outside the working directory, Astro put its server bundle in `<cwd>/.astro/` and failed to find React there, as in a CI job run from a project's checkout. The kit now builds from its own folder and writes nothing to the caller's.
