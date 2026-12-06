// One page's cells → one ES module. A fence whose info string has `cell` (```js cell,
// ```tsx cell echo) is a live Observable cell, compiled by notebook-kit's transpiler; every other
// fence stays static code. `${…}` in prose is an inline expression cell.
//
// The module keeps each cell's source on the line it has in the Markdown file (padding with empty
// lines, the generated head of a cell joined onto its first line, inline cells sharing a line), so
// in dev, where Vite serves it unbundled, an error's stack names the Markdown line. Browsers apply
// source maps only in devtools, never to `error.stack`: hence the alignment. A cell that cannot
// reach its line (a `//` comment ending the line before) lands lower; the source map still points
// each of its lines at the Markdown line it came from.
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
  /** The fence's info string without `cell`, `echo`, `hidden`, `run`, for the echoed block. */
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

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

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
   * @param options.sources puts each shown cell's code in its placeholder, for readers that run
   * no cells (a blog's RSS feed); the page's CSS hides it and the runtime drops it
   */
  constructor(
    readonly mdPath: string | undefined,
    readonly options: { sources?: boolean } = {},
  ) {}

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
    run = false,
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
        run ? "run: true" : "",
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
      meta.includes("run"),
    );
    const hidden = meta.includes("hidden");
    // `run`: the cell waits for its Run button (and the cells reading it wait with it).
    const run = meta.includes("run");
    const echo = meta.includes("echo");
    // With `sources`, a reader that runs no cells (an RSS feed) sees the cell's code; the page's
    // CSS hides it and the runtime drops it before the cell displays.
    const source =
      !this.options.sources || hidden || echo
        ? ""
        : `<pre class="sw-cell-source"><code>${escapeHtml(fence.value)}</code></pre>`;
    return {
      echo,
      staticMeta: meta.filter((m) => !["cell", "echo", "hidden", "run"].includes(m)).join(" "),
      html: `<div class="sw-cell" data-cell="${id}"${run ? " data-run" : ""}${hidden ? " hidden" : ""}>${source}</div>`,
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
    // One line of prelude: a cell's source starts on Markdown line 2 at the earliest.
    const lines = [
      `import { run } from ${JSON.stringify(clientPath)}; export default (root) => run(root, ${JSON.stringify(name)}, [`,
    ];
    // The Markdown line (0-based) each generated line stands for; unset: its own index.
    const from: (number | undefined)[] = [];
    // Whether the last line may take more code (no `//` comment would swallow it).
    let open = false;
    for (const e of [...this.#entries].sort((a, b) => a.line - b.line)) {
      const md = e.line - 1;
      // The body's line holding the source's first line; the lines before it are generated
      // (the arrow's head, `return (`) and join the definition's head on that line.
      const found = e.body.findIndex((l, i) => i > 0 && l.trim() === e.first.trim());
      const at = found > 0 ? found : Math.min(1, e.body.length);
      const head = [e.head, ...e.body.slice(0, at)].join(" ");
      const rest = e.body.slice(at);
      // An inline cell's generated end (`)`, `}`) joins its last line unless a comment ends it.
      const inline = e.head.includes("inline: true");
      let tail = 0;
      while (inline && tail < rest.length - 1 && /^[)}]$/.test(rest[rest.length - 1 - tail].trim()))
        tail++;
      const body = tail ? rest.slice(0, -tail) : rest;
      const end = rest.slice(rest.length - tail).join(" ");
      const startLine = (text: string) => {
        if (open && lines.length - 1 === md) lines[lines.length - 1] += ` ${text}`;
        else {
          while (lines.length < md) lines.push("");
          lines.push(text);
        }
        from[lines.length - 1] = md;
      };
      if (!body.length) {
        startLine(e.body.length ? `${head} ${end} },` : head);
        open = true;
        continue;
      }
      startLine(`${head}${e.body.length ? body[0] : ""}`);
      for (const [i, l] of body.slice(1).entries()) {
        lines.push(l);
        from[lines.length - 1] = md + 1 + i;
      }
      const last = lines[lines.length - 1];
      if (end && last.includes("//")) {
        lines.push(`${end} },`);
        from[lines.length - 1] = from[lines.length - 2];
      } else lines[lines.length - 1] = `${last}${end ? ` ${end}` : ""} },`;
      open = !lines[lines.length - 1].includes("//");
    }
    lines.push("]);", "");
    const code = lines.join("\n");
    const targets = lines.map((_, i) => from[i] ?? i);
    return { code, map: lineMap(targets, this.mdPath ?? name, markdown) };
  }
}

export interface SourceMap {
  version: 3;
  sources: string[];
  sourcesContent?: string[];
  names: string[];
  mappings: string;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function vlq(n: number): string {
  let v = n < 0 ? (-n << 1) | 1 : n << 1;
  let out = "";
  do {
    const digit = v & 31;
    v >>>= 5;
    out += B64[v ? digit | 32 : digit];
  } while (v);
  return out;
}

/** Generated line i to Markdown line `targets[i]` (0-based), column 0. */
function lineMap(targets: number[], source: string, content?: string): SourceMap {
  // VLQ segments [column 0, source 0, line delta, column 0].
  let previous = 0;
  const mappings = targets
    .map((t) => {
      const segment = `AA${vlq(t - previous)}A`;
      previous = t;
      return segment;
    })
    .join(";");
  return {
    version: 3,
    sources: [source],
    ...(content !== undefined ? { sourcesContent: [content] } : {}),
    names: [],
    mappings,
  };
}
