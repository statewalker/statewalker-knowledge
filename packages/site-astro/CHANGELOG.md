# @statewalker/site-astro

## 0.4.1

### Patch Changes

- 14af8ed: Cells' `Inputs.date`, `Inputs.datetime`, `Inputs.color` and `Inputs.file` are now drawn by the kit, as shadcn/ui's Input in the design's colors, with Observable Inputs' API and values (a colour's hex value is announced as it changes). Every Observable widget that draws a control is now the kit's; `Inputs.form`, `bind` and `input` stay Observable's and work with them.

## 0.4.0

### Minor Changes

- 81c78cc: Every build writes `/llms.txt` and `/llms-full.txt` (llmstxt.org): the site's pages grouped by its navigation, each with its front matter `agentSummary` or `description`, and every page's Markdown with cells' code kept. `site.json` `llms` switches them off (`false`) or adds sections of links; `sw-site check` fails a build without them or with a link of `llms.txt` that names no page.

### Patch Changes

- a79b480: A page's lead paragraph in `llms.txt` may start with `**bold**` or `*italic*`: a list marker now needs whitespace after it.
- d540222: Cells' `Inputs.select`, `Inputs.range`, `Inputs.number`, `Inputs.text` (with `email`, `tel`, `url`, `password`), `Inputs.textarea` and `Inputs.search` are now drawn by the kit, as shadcn/ui's Select, Slider, Input and Textarea, in the design's colors, with Observable Inputs' API and values; a range's slider is named by its label, and a search's result count is announced.
- eac2bea: Cells' `Inputs.button`, `Inputs.toggle`, `Inputs.checkbox` and `Inputs.radio` are now drawn by the kit: native controls styled as shadcn/ui draws them, in the design's colors (shadcn's variables, else Starlight's), named for assistive technology (a toggle is a switch, a group is named by its label), with Observable Inputs' API and values. The other widgets are still Observable's.
- 79811ce: Cells' `Inputs.table` is now drawn by the kit, as shadcn/ui's Table in the design's colors, with Observable Inputs' API and values (lazy rows, sorting, single or multiple selection, shift-click ranges). Its selection boxes are named ("Select all rows", "Select row <n>"), and its column headers are buttons that sort by keyboard too and tell their order through `aria-sort`.
- d7e264b: llms.txt keeps `<placeholders>` inside code spans when it summarizes a page by its lead; only real HTML tags outside code spans are removed.
- c8d9238: llms.txt summarizes a page with neither `agentSummary` nor `description` by its first paragraph after its title, so the repository READMEs a site renders through `sources` get a summary without front matter.

## 0.3.2

### Patch Changes

- 73a84e1: `sw-site check` opens two pages per core at once (at least four; it was always four), which cut cellb.dev's check from 238 s to 182 s on four cores, and takes `--concurrency <n>`.

## 0.3.1

### Patch Changes

- ffaa882: The Umami script names the site's host (`data-domains`, from `url`), so visits are counted on the published site only: a dev server, a local build or a copy of the site counts none.

## 0.3.0

### Minor Changes

- d5fafb2: `sw-site check` checks each page's accessibility (axe-core's WCAG 2.2 A and AA rules, in light and dark) and whether it fits a 360px phone screen: new problem kinds `a11y` and `phone-width`, `--no-a11y` to skip them, and a site's `check` module may declare known findings with `expect("a11y", …)`.
  
  What it found in the kit is fixed: tables with a header fit the column from 64rem, their header row sticky below the top bar (cells keep whole words); below that every table scrolls sideways in a box the keyboard reaches; API pages' code blocks scroll in their box; inline code wraps on phones; the base design's search shortcut and Observable Inputs' buttons under other designs meet AA contrast. The rendering cache is cleared when the design's files or the kit's version change, so a rebuild never links a stylesheet it no longer writes.

## 0.2.4

### Patch Changes

- 04fd1de: Code blocks on touch screens leave room above the code for the copy button, which no longer covers the first lines.
- 31abb56: Tables read on phones: below 40rem each row is a block, each cell under its column's header, under every design.

## 0.2.3

### Patch Changes

- 36e9557: A `run` cell option: the cell waits for its Run button (and releases the held cells above it); `sw-site check` presses it.

## 0.2.2

### Patch Changes

- 00fffb9: A site that installs a package notebook-kit's standard library loads from esm.sh (jszip) builds again: what notebook-kit's folder cannot resolve comes from the site (statewalker/statewalker-knowledge#81).

## 0.2.1

### Patch Changes

- 4153b2a: `sw-site check` serves `_redirects` before files, as the httpeers sites host does, and reports a page a redirect covers as `redirected` (statewalker/statewalker-knowledge#95).

## 0.2.0

### Minor Changes

- ab31123: What the cellb.dev pilot needed (statewalker-root#572): `site.json` `csp` takes `blob:` for
  `script-src`; Observable Inputs run under the policy (htl's handler placeholders are no inline
  handlers any more); `sw-site check` asks no privacy link of HTML files the site serves as they
  are; an API page's README links go where the README's own links go (`apiPages({ fileLink })`).
  `sw-site check` opens each page in a browser context of its own.
  `CheckContext.expect(kind, message)` lets a site's check module declare the console errors and page errors a page has on purpose.
- bc88fe8: Two additions for documenting code that targets a runtime (statewalker-root#572):
  - `site.json` `aliases` lets cells import a module by a name no package has (`cloudflare:workers` → `lib/workers.ts`).
  - A static fence with `src="<path>"` shows a repository file, titled with its path. A missing file, or one outside the repository, fails the build.

### Patch Changes

- 4837424: A design's components may import Astro and Starlight (`@astrojs/starlight/components`) from outside the kit: they resolve to the kit's own copies (Vite `resolve.dedupe`). Before, a design folder in a project failed to build.
- Updated dependencies [ab31123]
  - @statewalker/site-api-reference@0.2.0

## 0.1.1

### Patch Changes

- 9def9fe: `sw-site build` and `check` work from any folder. With `--out` outside the working directory, Astro put its server bundle in `<cwd>/.astro/` and failed to find React there, as in a CI job run from a project's checkout. The kit now builds from its own folder and writes nothing to the caller's.

## 0.1.0

### Minor Changes

- 41e3805: First release: `sw-site dev|build|check|preview <site>` builds a project's site folder (`site.json` and Markdown) with Astro and Starlight. It includes Observable cells in Markdown, page generators (an API reference from TypeDoc), the site standard (CSP, `_headers`, `_redirects`, SEO), a base design on shadcn/ui tokens, and an optional blog.

### Patch Changes

- Updated dependencies [1cd999d]
  - @statewalker/site-api-reference@0.1.0
