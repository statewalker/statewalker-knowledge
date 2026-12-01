// The site-checks fixture project (`packages/site-checks/test/fixtures/demo-repo`), made complete
// for the statewalker preset, with a fixture copy of the root glossary mounted as the site's
// `root` source (`sources/root/`): the preset reads it there, never from a copy in `site/`.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { SiteConfigLike } from "@statewalker/site-checks";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";

const here = dirname(fileURLToPath(import.meta.url));
export const DEMO_DIR = join(here, "../../site-checks/test/fixtures/demo-repo");
export const ROOT_GLOSSARY = readFileSync(join(here, "fixtures/root/GLOSSARY.md"), "utf8");

function walk(base: string, dir: string, out: Record<string, string>) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(base, path, out);
    else out[relative(base, path)] = readFileSync(path, "utf8");
  }
  return out;
}

const page = (title: string, description: string) =>
  `---\ntitle: ${title}\ndescription: ${description}\ntags: [guide]\n---\n\n# ${title}\n`;

/** The demo project with the sections the preset requires, and the root source mounted. */
export function completeSite(): Record<string, string> {
  return {
    ...walk(DEMO_DIR, DEMO_DIR, {}),
    "site/pages/concepts.md": page("Concepts", "Greetings and the Fibonacci sequence."),
    "site/pages/architecture.md": page("Architecture", "How the greeter is built."),
    "sources/root/GLOSSARY.md": ROOT_GLOSSARY,
  };
}

/** The demo config (as `defineSite` returns it) with an API reference and described tags. */
export function completeConfig(): SiteConfigLike {
  return {
    title: "Demo project",
    description: "A demo site built by the generic site generator",
    url: "https://demo.statewalker.com",
    preset: "@statewalker/site-preset",
    tags: {
      demo: "The demo project.",
      "site-generator": "How the site is generated.",
      guide: "Guides.",
      cells: "Live cells.",
      react: "React components in cells.",
      data: "Data files and loaders.",
    },
    nav: [{ page: "" }, { page: "guide/getting-started" }],
    packages: { "@demo/greeter": "packages/greeter/src/index.ts" },
    api: { "@demo/greeter": "packages/greeter" },
    repoFiles: { "README.md": "readme", "GLOSSARY.md": "glossary", "CHANGELOG.md": "changelog" },
  };
}

export async function memFiles(files: Record<string, string>): Promise<FilesApi> {
  const fs = new MemFilesApi();
  const enc = new TextEncoder();
  for (const [path, text] of Object.entries(files)) await fs.write(`/${path}`, [enc.encode(text)]);
  return fs;
}
