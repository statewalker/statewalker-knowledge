// Runs one page's cells with notebook-kit's runtime. Each cell displays into its placeholder,
// and the cells of a page share one reactive namespace. A failing cell shows its error in place
// and logs it (with its stack, whose frame names the Markdown line in dev).
import { library, NotebookRuntime } from "@observablehq/notebook-kit/runtime";

export interface CellDef {
  id: number;
  /** The Markdown line of the cell's first source line. */
  line: number;
  body?: (...args: unknown[]) => unknown;
  inputs?: string[];
  outputs?: string[];
  output?: string;
  autodisplay?: boolean;
  autoview?: boolean;
  automutable?: boolean;
  /** The transpiler refused the cell. */
  error?: string;
  /** `${…}` in prose: shown as text, or as the node it gives. */
  inline?: boolean;
}

const inlineObserver = (page: string, cell: CellDef) => (state: { root: HTMLElement }) => ({
  _error: false,
  _node: state.root,
  pending() {
    state.root.classList.add("sw-cell--pending");
  },
  fulfilled(value: unknown) {
    state.root.classList.remove("sw-cell--pending", "sw-cell--error");
    state.root.replaceChildren(
      value instanceof Node ? value : document.createTextNode(String(value)),
    );
  },
  rejected(error: unknown) {
    console.error(`${page}:${cell.line}:`, error);
    state.root.classList.remove("sw-cell--pending");
    state.root.classList.add("sw-cell--error");
    state.root.textContent = String((error as Error)?.message ?? error);
  },
});

export function run(root: ParentNode, page: string, cells: CellDef[]) {
  const notebook = new NotebookRuntime({ ...library });
  for (const cell of cells) {
    const el = root.querySelector<HTMLElement>(`.sw-cell[data-cell="${cell.id}"]`);
    if (!el) continue;
    // Where the cell is written, for errors and for `sw-site check`'s report.
    el.dataset.source = `${page}:${cell.line}`;
    // The code shown to readers that run no cells: the cell's output takes its place.
    el.querySelector(":scope > .sw-cell-source")?.remove();
    if (cell.error) {
      el.classList.add("sw-cell--error");
      el.textContent = `${page}:${cell.line}: ${cell.error}`;
      console.error(`${page}:${cell.line}: ${cell.error}`);
      continue;
    }
    notebook.define(
      { root: el as HTMLDivElement, expanded: [], variables: [] },
      { ...cell, body: cell.body } as never,
      cell.inline ? (inlineObserver(page, cell) as never) : undefined,
    );
  }
  return notebook;
}
