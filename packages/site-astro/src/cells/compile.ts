// One page's cells → one ES module. A fence whose info string has `cell` (```js cell,
// ```tsx cell echo) is a live Observable cell, compiled by notebook-kit's transpiler; every other
// fence stays static code. `${…}` in prose is an inline expression cell.
//
// The module keeps each cell's source on the line it has in the Markdown file (padding with empty
// lines), so in dev, where Vite serves it unbundled, an error's stack names the Markdown line; a
// line-for-line source map does the same in devtools and through bundling. Browsers apply source
// maps only in devtools, never to `error.stack`: hence the alignment.
import { dirname, resolve } from "node:path";
import { transpileJavaScript, transpileTypeScript } from "@observablehq/notebook-kit";

const MODES: Record<string, "js" | "ts" | "tsx"> = {
  js: "js",
  javascript: "js",
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
  jsx: "tsx",
};

export interface CellFence {
  lang?: string | null;
  meta?: string | null;
  value: string;
  /** The fence's opening line in the Markdown file (1-based). */
  line?: number;
}

export interface CellPlan {
  /** Show the source as a static code block above the output. */
  echo: boolean;
  /** The fence's info string without `cell`, `echo`, `hidden`, for the echoed block. */
  staticMeta: string;
  /** The placeholder the page's cells module displays into. */
  html: string;
}

interface Entry {
  id: number;
  /** The Markdown line the cell's first source line is on. */
  line: number;
  /** The definition's fields, all on one line, before `body: `. */
  head: string;
  /** The compiled body's lines, or none for a cell that did not compile. */
  body: string[];
  /** The source's first line, to find it in the body. */
  first: string;
}

/** `true` when a fence is a cell. */
export function isCellFence(fence: Pick<CellFence, "lang" | "meta">): boolean {
  return (
    !!MODES[fence.lang ?? ""] &&
    String(fence.meta ?? "")
      .split(/\s+/)
      .includes("cell")
  );
}

export class PageCells {
  readonly #entries: Entry[] = [];
  /**
   * @param mdPath the Markdown file (relative imports resolve from its folder)
   * @param importPath maps an import specifier before Vite resolves it
   */
  constructor(readonly mdPath: string | undefined) {}

  get size() {
    return this.#entries.length;
  }

  #resolveImport = (s: string) =>
    s.startsWith("npm:")
      ? s.slice(4)
      : (s.startsWith("./") || s.startsWith("../")) && this.mdPath
        ? resolve(dirname(this.mdPath), s)
        : s;

  #push(
    line: number,
    source: string,
    compile: () => Record<string, unknown> & { body: string },
    inline: boolean,
  ) {
    const id = this.#entries.length + 1;
    const first = source.split("\n").find((l) => l.trim()) ?? "";
    try {
      const { body, ...d } = compile();
      const fields = [
        `id: ${id}`,
        inline ? "inline: true" : "",
        `inputs: ${JSON.stringify(d.inputs ?? [])}`,
        inline ? "" : `outputs: ${JSON.stringify(d.outputs ?? [])}`,
        !inline && d.output !== undefined ? `output: ${JSON.stringify(d.output)}` : "",
        `autodisplay: ${inline || !!d.autodisplay}`,
        inline ? "" : `autoview: ${!!d.autoview}, automutable: ${!!d.automutable}`,
        `line: ${line}`,
      ].filter(Boolean);
      this.#entries.push({
        id,
        line,
        head: `{ ${fields.join(", ")}, body: `,
        body: body.split("\n"),
        first,
      });
    } catch (error) {
      const message = String((error as Error)?.message ?? error);
      this.#entries.push({
        id,
        line,
        head: `{ id: ${id},${inline ? " inline: true," : ""} line: ${line}, error: ${JSON.stringify(message)} },`,
        body: [],
        first,
      });
    }
    return id;
  }

  /** The plan for a fence, or `undefined` when it is not a cell. */
  add(fence: CellFence): CellPlan | undefined {
    if (!isCellFence(fence)) return undefined;
    const meta = String(fence.meta ?? "")
      .split(/\s+/)
      .filter(Boolean);
    const mode = MODES[fence.lang ?? ""] as "js" | "ts" | "tsx";
    const options = { resolveImport: this.#resolveImport };
    const id = this.#push(
      (fence.line ?? 0) + 1,
      fence.value,
      () =>
        (mode === "js"
          ? transpileJavaScript(fence.value, options)
          : transpileTypeScript(fence.value, options, mode)) as never,
      false,
    );
    const hidden = meta.includes("hidden");
    return {
      echo: meta.includes("echo"),
      staticMeta: meta.filter((m) => !["cell", "echo", "hidden"].includes(m)).join(" "),
      html: `<div class="sw-cell" data-cell="${id}"${hidden ? " hidden" : ""}></div>`,
    };
  }

  /** An inline `${expr}` on Markdown line `line`; returns its placeholder. */
  addInline(expr: string, line: number): string {
    const id = this.#push(
      line,
      expr,
      () => transpileJavaScript(expr, { resolveImport: this.#resolveImport }) as never,
      true,
    );
    return `<span class="sw-cell sw-cell--inline" data-cell="${id}"></span>`;
  }

  /**
   * The page's module, its lines aligned with the Markdown file's, and its source map.
   * `clientPath` is the runtime the module imports; `name` names the page in errors.
   */
  module(clientPath: string, name: string, markdown?: string): { code: string; map: SourceMap } {
    const lines = [
      `import { run } from ${JSON.stringify(clientPath)};`,
      `export default (root) => run(root, ${JSON.stringify(name)}, [`,
    ];
    for (const e of [...this.#entries].sort((a, b) => a.line - b.line)) {
      // The body's line holding the source's first line goes on the cell's Markdown line.
      const at = e.body.findIndex((l, i) => i > 0 && l.trim() === e.first.trim());
      const start = e.line - (at > 0 ? at : 1);
      while (lines.length < start - 1) lines.push("");
      if (!e.body.length) {
        lines.push(e.head);
        continue;
      }
      lines.push(e.head + e.body[0]);
      lines.push(...e.body.slice(1));
      lines[lines.length - 1] += " },";
    }
    lines.push("]);", "");
    const code = lines.join("\n");
    return { code, map: lineMap(lines.length, this.mdPath ?? name, markdown) };
  }
}

export interface SourceMap {
  version: 3;
  sources: string[];
  sourcesContent?: string[];
  names: string[];
  mappings: string;
}

/** Each generated line to the same line of the Markdown file, column 0. */
function lineMap(count: number, source: string, content?: string): SourceMap {
  // VLQ segments [column 0, source 0, line +0 | +1, column 0]: "AAAA" then "AACA".
  const mappings = Array.from({ length: count }, (_, i) => (i === 0 ? "AAAA" : "AACA")).join(";");
  return {
    version: 3,
    sources: [source],
    ...(content !== undefined ? { sourcesContent: [content] } : {}),
    names: [],
    mappings,
  };
}
