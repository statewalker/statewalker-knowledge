// Runs one page's cells with notebook-kit's runtime: each cell displays into its
// `<div class="sw-cell" data-cell="N">`, and cells of a page share one namespace (reactive).
import { library, NotebookRuntime } from "@observablehq/notebook-kit/runtime";

export interface CellDef {
  id: number;
  body?: (...args: unknown[]) => unknown;
  inputs?: string[];
  outputs?: string[];
  output?: string;
  autodisplay?: boolean;
  autoview?: boolean;
  automutable?: boolean;
  error?: string;
  /** `${…}` in prose: shown as text, or as the DOM node it gives. */
  inline?: boolean;
}

const inlineObserver = (state: { root: HTMLElement }) => ({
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
    state.root.classList.add("sw-cell--error");
    state.root.textContent = String((error as Error)?.message ?? error);
  },
});

export function run(root: ParentNode, cells: CellDef[]) {
  const nb = new NotebookRuntime({ ...library });
  for (const cell of cells) {
    const el = root.querySelector<HTMLElement>(`.sw-cell[data-cell="${cell.id}"]`);
    if (!el) continue;
    if (cell.error) {
      el.className += " sw-cell--error";
      el.textContent = cell.error;
      continue;
    }
    nb.define(
      { root: el as HTMLDivElement, expanded: [], variables: [] },
      { ...cell, body: cell.body! } as never,
      cell.inline ? (inlineObserver as never) : undefined,
    );
  }
  return nb;
}
