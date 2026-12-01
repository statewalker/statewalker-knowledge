// The fixture as the kit builds it today. Live cells beyond `js`, workspace packages, site
// components, data, snippets and repository files are statewalker-root#501's (built in parallel):
// their pages leave the build until it lands, and `guide/inputs` stands in for the `js` part of
// `guide/live-cells` so the generic input checks run. Drop this file when #501 merges and build
// `fixture()` as it is.
import { fixture } from "../test/fixture.ts";

/** Pages of the fixture the kit cannot build before statewalker-root#501. */
export const NEEDS_501 = ["guide/getting-started", "guide/live-cells", "guide/data"];

export function todayProject(): Record<string, string> {
  const files = fixture();
  for (const slug of NEEDS_501) delete files[`site/pages/${slug}.md`];
  files["site/site.config.ts"] = [
    `import { defineSite } from "@statewalker/site-generator";`,
    ``,
    `export default defineSite({`,
    `  title: "Demo project",`,
    `  description: "A demo site built by the generic site generator",`,
    `  url: "https://demo.statewalker.com",`,
    `  themeOverride: "theme/overrides.css",`,
    `  tags: ["demo", "site-generator", "guide", "cells", "react", "data"],`,
    `  nav: [{ page: "", title: "Home" }, { title: "Guide", children: [{ page: "guide/inputs" }] }],`,
    `});`,
    ``,
  ].join("\n");
  files["site/pages/guide/inputs.md"] = [
    `---`,
    `title: Inputs`,
    `description: Inputs driving js cells, a chart and a table.`,
    `---`,
    ``,
    `# Inputs`,
    ``,
    "```js",
    `const n = view(Inputs.range([1, 20], {value: 5, step: 1, label: "n"}));`,
    "```",
    ``,
    "```js",
    `const name = view(Inputs.text({label: "Name", value: "world"}));`,
    "```",
    ``,
    "```js",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a cell's source, not a template
    'html`<p data-testid="greeting">Hello, ${name}!</p>`',
    "```",
    ``,
    "```js",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a cell's source, not a template
    'html`<p>The square of <b>${n}</b> is <span data-testid="square">${n * n}</span>.</p>`',
    "```",
    ``,
    "```js",
    `Plot.barY([3, 1, 4, 1, 5]).plot({height: 160})`,
    "```",
    ``,
    "```js",
    `Inputs.table([{x: 1}, {x: 2}, {x: n}])`,
    "```",
    ``,
  ].join("\n");
  return files;
}
