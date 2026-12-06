---
"@statewalker/site-astro": patch
---

A design's components may import Astro and Starlight (`@astrojs/starlight/components`) from outside the kit: they resolve to the kit's own copies (Vite `resolve.dedupe`). Before, a design folder in a project failed to build.
