// A page generator: pages, data the pages import, a file to serve, and sidebar entries.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GenerateContext, GenerateResult } from "@statewalker/site-astro";

export default function generate({
  contentDir,
  dataDir,
  publicDir,
}: GenerateContext): GenerateResult {
  const examples = [
    { id: "one", title: "Example one", answer: 41 },
    { id: "two", title: "Example two", answer: 42 },
  ];
  mkdirSync(join(contentDir, "examples"), { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(publicDir, { recursive: true });
  writeFileSync(join(dataDir, "examples.json"), JSON.stringify(examples));
  writeFileSync(join(publicDir, "examples.txt"), "served as is\n");
  for (const e of examples)
    writeFileSync(
      join(contentDir, "examples", `${e.id}.md`),
      [
        `# ${e.title}`,
        "",
        "```js cell",
        'import examples from "@generated/data/examples.json";',
        `display(html\`<p class="answer">answer \${examples.find((x) => x.id === "${e.id}").answer}</p>\`);`,
        "```",
        "",
      ].join("\n"),
    );
  return {
    pages: examples.length,
    nav: {
      examples: [
        {
          label: "Examples",
          items: examples.map((e) => ({
            page: `examples/${e.id}`,
            ...(e.answer !== 42 ? { badge: { text: "differs", variant: "caution" as const } } : {}),
          })),
        },
      ],
    },
  };
}
