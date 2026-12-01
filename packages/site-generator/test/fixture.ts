// The tracer-bullet site: one notebook page with one live `js` cell, configured with defineSite.
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";

export const FIXTURE: Record<string, string> = {
  "site/site.config.ts": [
    `import { defineSite } from "@statewalker/site-generator";`,
    ``,
    `export default defineSite({`,
    `  title: "Tracer site",`,
    `  description: "One page, one cell.",`,
    `  url: "https://tracer.example.com",`,
    `});`,
    ``,
  ].join("\n"),
  "site/pages/index.md": [
    `---`,
    `title: Home`,
    `description: The only page.`,
    `---`,
    ``,
    `# Hello from the tracer`,
    ``,
    "```js",
    `html\`<p class="font-semibold" data-testid="answer">The answer is \${6 * 7}</p>\``,
    "```",
    ``,
  ].join("\n"),
};

export async function fixtureFiles(files: Record<string, string> = FIXTURE): Promise<FilesApi> {
  const fs = new MemFilesApi();
  const enc = new TextEncoder();
  for (const [path, text] of Object.entries(files)) await fs.write(`/${path}`, [enc.encode(text)]);
  return fs;
}
