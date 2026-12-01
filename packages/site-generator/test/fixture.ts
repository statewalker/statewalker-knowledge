// The fixture site: a home page with one live `js` cell and a prose page, both tagged, configured
// with defineSite (tag vocabulary, social card, statistics host, a CSP extension).
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";

// A 1x1 PNG: the site's social card.
export const SOCIAL_CARD = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

export const FIXTURE: Record<string, string | Uint8Array> = {
  "site/site.config.ts": [
    `import { defineSite } from "@statewalker/site-generator";`,
    ``,
    `export default defineSite({`,
    `  title: "Tracer site",`,
    `  description: "One page, one cell.",`,
    `  url: "https://tracer.example.com",`,
    `  tags: ["cells", "guides"],`,
    `  ogImage: "social-card.png",`,
    `  analytics: { provider: "umami", src: "https://stats.example.com/script.js", websiteId: "w1" },`,
    `  privacy: "https://hub.example.com/privacy/",`,
    `  csp: { "frame-src": ["https://demo.example.com"] },`,
    `});`,
    ``,
  ].join("\n"),
  "site/pages/index.md": [
    `---`,
    `title: Home`,
    `description: The home page.`,
    `tags: [cells]`,
    `---`,
    ``,
    `# Hello from the tracer`,
    ``,
    "```js",
    `html\`<p class="font-semibold" data-testid="answer">The answer is \${6 * 7}</p>\``,
    "```",
    ``,
  ].join("\n"),
  "site/pages/guide.md": [
    `---`,
    `title: Guide`,
    `description: How to write a page.`,
    `tags: [cells, guides]`,
    `---`,
    ``,
    `# Writing a page`,
    ``,
    `Prose only.`,
    ``,
  ].join("\n"),
  "site/social-card.png": SOCIAL_CARD,
};

export async function fixtureFiles(
  files: Record<string, string | Uint8Array> = FIXTURE,
): Promise<FilesApi> {
  const fs = new MemFilesApi();
  const enc = new TextEncoder();
  for (const [path, content] of Object.entries(files)) {
    await fs.write(`/${path}`, [typeof content === "string" ? enc.encode(content) : content]);
  }
  return fs;
}
