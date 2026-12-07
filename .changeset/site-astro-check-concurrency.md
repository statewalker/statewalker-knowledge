---
"@statewalker/site-astro": patch
---

`sw-site check` opens two pages per core at once (at least four; it was always four), which cut cellb.dev's check from 238 s to 182 s on four cores, and takes `--concurrency <n>`.
