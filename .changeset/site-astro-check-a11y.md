---
"@statewalker/site-astro": minor
---

`sw-site check` checks each page's accessibility (axe-core's WCAG 2.2 A and AA rules, in light and dark) and whether it fits a 360px phone screen: new problem kinds `a11y` and `phone-width`, `--no-a11y` to skip them, and a site's `check` module may declare known findings with `expect("a11y", …)`.

What it found in the kit is fixed: tables with a header fit the column from 64rem, their header row sticky below the top bar (cells keep whole words); below that every table scrolls sideways in a box the keyboard reaches; API pages' code blocks scroll in their box; inline code wraps on phones; the base design's search shortcut and Observable Inputs' buttons under other designs meet AA contrast. The rendering cache is cleared when the design's files or the kit's version change, so a rebuild never links a stylesheet it no longer writes.
