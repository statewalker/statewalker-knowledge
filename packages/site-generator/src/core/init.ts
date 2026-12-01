// `init`: the smallest `site/` folder that passes the checks with the statewalker preset: a
// config naming the preset and a described tag vocabulary, and one page per required section.
import type { FilesApi } from "@statewalker/webrun-files";
import { writeText } from "./fs.ts";

export interface InitOptions {
  /** The site's title: the project's name. */
  title: string;
}

export interface InitResult {
  /** The files written, relative to the project root; empty when `refusal` is set. */
  written: string[];
  /** Why nothing was written: the project already has a `site/`. */
  refusal?: string;
}

// Front matter values are written as JSON strings, which YAML reads as they are: a title such as
// `Cellb: durable objects` or `[draft] lib` would otherwise be misread.
const page = (title: string, description: string, tags: string[], body: string) =>
  [
    "---",
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(description)}`,
    ...(tags.length ? [`tags: [${tags.join(", ")}]`] : []),
    "---",
    "",
    `# ${title}`,
    "",
    body.trim(),
    "",
  ].join("\n");

function siteFiles(title: string): Record<string, string> {
  return {
    "site/site.config.ts": [
      `import { defineSite } from "@statewalker/site-generator";`,
      ``,
      `export default defineSite({`,
      `  title: ${JSON.stringify(title)},`,
      `  description: ${JSON.stringify(`The documentation of ${title}.`)},`,
      `  preset: "@statewalker/site-preset",`,
      `  tags: {`,
      `    guide: "How to use the project, step by step.",`,
      `    reference: "What the project is made of: concepts, architecture, API.",`,
      `  },`,
      `  nav: [`,
      `    { page: "", title: "Home" },`,
      `    { page: "getting-started" },`,
      `    { page: "concepts" },`,
      `    { page: "architecture" },`,
      `    { page: "api" },`,
      `    { page: "glossary" },`,
      `  ],`,
      `});`,
      ``,
    ].join("\n"),
    "site/pages/index.md": page(
      title,
      `What ${title} is and where to start.`,
      [],
      `What this project does, for whom, in a paragraph. Then [get started](/getting-started/).`,
    ),
    "site/pages/getting-started.md": page(
      "Getting started",
      `Install ${title} and use it for the first time.`,
      ["guide"],
      "How to install the project and the first thing to do with it.",
    ),
    "site/pages/concepts.md": page(
      "Concepts",
      `The ideas ${title} is built on.`,
      ["reference"],
      "The few ideas a reader needs before the details, each in a paragraph.",
    ),
    "site/pages/architecture.md": page(
      "Architecture",
      `How ${title} is put together.`,
      ["reference"],
      "The packages, what each holds, and how they depend on each other.",
    ),
    "site/pages/api.md": page(
      "API reference",
      `The public API of ${title}.`,
      ["reference"],
      "Name the packages to document in `site.config.ts` (`api: { name: folder }`): their pages\n" +
        "are generated from the exported types.",
    ),
    "site/pages/glossary.md": page(
      "Glossary",
      `The terms ${title} uses.`,
      ["reference"],
      "The project's own terms, one `**Term**: definition` each. Terms the statewalker root\n" +
        "glossary defines are linked to it, never defined again.",
    ),
  };
}

/** Writes a minimal `site/` into `project`, unless it already has one. */
export async function initSite(project: FilesApi, options: InitOptions): Promise<InitResult> {
  if (await project.exists("site"))
    return { written: [], refusal: "site/ already exists; init writes only a new site/" };
  const written: string[] = [];
  for (const [path, text] of Object.entries(siteFiles(options.title))) {
    await writeText(project, path, text);
    written.push(path);
  }
  return { written };
}
