---
"@statewalker/site-astro": minor
---

Two additions for documenting code that targets a runtime (statewalker-root#572):
- `site.json` `aliases` lets cells import a module by a name no package has (`cloudflare:workers` → `lib/workers.ts`).
- A static fence with `src="<path>"` shows a repository file, titled with its path. A missing file, or one outside the repository, fails the build.
