---
"@statewalker/site-astro": minor
---

Every build writes `/llms.txt` and `/llms-full.txt` (llmstxt.org): the site's pages grouped by its navigation, each with its front matter `agentSummary` or `description`, and every page's Markdown with cells' code kept. `site.json` `llms` switches them off (`false`) or adds sections of links; `sw-site check` fails a build without them or with a link of `llms.txt` that names no page.
