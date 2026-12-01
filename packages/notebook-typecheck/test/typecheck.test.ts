// Type checking a project's notebook pages: each page's ts/tsx cells form one reactive module (a
// cell sees every other cell's names, whatever their order), checked against the project's
// workspace packages, and every error is reported at its Markdown line.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { typecheckPages, typecheckProject } from "../src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const PROJECT = join(here, "../../site-checks/test/fixtures/demo-repo");
const packages = { "@demo/greeter": "packages/greeter/src/index.ts" };

const page = (...cells: string[]) =>
  `---\ntitle: T\ndescription: D\n---\n\n# T\n\n${cells.map((c) => `\`\`\`${c}\n\`\`\`\n`).join("\n")}`;

function check(text: string) {
  const path = "site/pages/probe.md";
  return typecheckPages({ projectDir: PROJECT, packages, pages: [{ path, text }] }).get(path);
}

describe("typecheckPages()", () => {
  it("passes a cell that calls a workspace package correctly", () => {
    expect(
      check(
        page('ts\nimport { greet } from "@demo/greeter";', 'ts\nconst m: string = greet("x");'),
      ),
    ).toEqual([]);
  });

  it("fails a call with a wrong argument type, at the Markdown line of the call", () => {
    // Lines: 1-4 front matter, 6 heading, 8 fence, 9 import, 10 fence close, 12 fence, 13 call.
    const diagnostics = check(
      page('ts\nimport { greet } from "@demo/greeter";', "ts\nconst m: string = greet(42);"),
    );
    expect(diagnostics).toEqual([
      {
        line: 13,
        column: 25,
        code: 2345,
        message: "Argument of type 'number' is not assignable to parameter of type 'string'.",
      },
    ]);
  });

  it("fails an import of a missing export", () => {
    expect(check(page('ts\nimport { farewell } from "@demo/greeter";'))).toEqual([
      expect.objectContaining({ line: 9, column: 10, code: 2305 }),
    ]);
  });

  it("accepts a name a later cell defines, and reports errors of reordered cells in place", () => {
    expect(
      check(page("ts\nconst shout: string = loud.toUpperCase();", 'ts\nconst loud = "hi";')),
    ).toEqual([]);
    expect(check(page("ts\nconst x: number = later;", 'ts\nconst later: string = "s";'))).toEqual([
      expect.objectContaining({ line: 9, column: 7, code: 2322 }),
    ]);
  });

  it("gives names from js cells and notebook built-ins the type any", () => {
    expect(
      check(
        page(
          "js\nconst n = view(Inputs.range([1, 20], {value: 5}));",
          'ts\nimport { fibonacci } from "@demo/greeter";',
          "ts\nconst xs: number[] = fibonacci(n);\ndisplay(html`<b>${xs.length}</b>`);",
        ),
      ),
    ).toEqual([]);
  });

  it("checks tsx cells against React's types and the site's components", () => {
    expect(
      check(
        page(
          'tsx\nimport { Counter } from "@site/components/Counter";',
          "tsx\n<Counter start={3} />",
        ),
      ),
    ).toEqual([]);
    expect(
      check(
        page(
          'tsx\nimport { Counter } from "@site/components/Counter";',
          'tsx\n<Counter start="three" />',
        ),
      ),
    ).toEqual([expect.objectContaining({ line: 13, code: 2322 })]);
  });

  it("ignores snippet fences and prose code", () => {
    expect(
      check(
        `# T\n\n\`\`\`ts src="packages/greeter/src/index.ts#greet"\n\`\`\`\n\n\`\`\`sh\nnot ts at all\n\`\`\`\n`,
      ),
    ).toEqual([]);
  });
});

describe("typecheckProject()", () => {
  it("checks the fixture's pages clean, with the config's workspace packages", () => {
    expect(typecheckProject({ project: PROJECT, config: { packages } })).toEqual([]);
  });
});
