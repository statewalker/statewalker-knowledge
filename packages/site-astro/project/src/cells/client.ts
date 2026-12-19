// Runs one page's cells with notebook-kit's runtime. Each cell displays into its placeholder,
// and the cells of a page share one reactive namespace. A failing cell shows its error in place
// and logs it (with its stack, whose frame names the Markdown line in dev).
import { library, NotebookRuntime } from "@observablehq/notebook-kit/runtime";

/**
 * The cells' `Inputs`: notebook-kit's, with the kit's own widgets in place of those it has ported
 * (statewalker/statewalker-root#601). Both load on a cell's first use.
 */
const Inputs = async () => {
  const [observable, kit] = await Promise.all([library.Inputs(), import("./inputs/index.ts")]);
  return { ...observable, ...kit };
};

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
  /** `run`: held until its Run button is pressed. */
  run?: boolean;
}

/**
 * A `run` cell's Run button, before its output. Pressing it releases this cell and every held
 * cell before it on the page, so a step's button runs the steps it builds on first. Until the
 * cell settles it carries `sw-cell--pending`, which `sw-site check` waits for.
 */
class Gate {
  readonly button = document.createElement("button");
  readonly #released: Promise<void>;
  #release!: () => void;
  #open = true;

  constructor(
    readonly el: HTMLElement,
    gates: Gate[],
  ) {
    this.#released = new Promise((resolve) => {
      this.#release = resolve;
    });
    const bar = document.createElement("div");
    bar.className = "sw-run";
    this.button.type = "button";
    this.button.textContent = "▶ Run";
    this.button.addEventListener("click", () => {
      for (const gate of gates.slice(0, gates.indexOf(this) + 1)) gate.release();
    });
    bar.append(this.button);
    el.before(bar);
  }

  release() {
    if (!this.#open) return;
    this.#open = false;
    this.button.disabled = true;
    this.button.textContent = "Running…";
    this.el.classList.add("sw-cell--pending");
    this.#release();
  }

  /** Marks the body's end on the button: ✓ Ran or ✗ Failed. */
  track(body: (...args: unknown[]) => unknown) {
    const gate = this;
    return async function (this: unknown, ...args: unknown[]) {
      try {
        const value = await body.apply(this, args);
        gate.#settle("✓ Ran");
        return value;
      } catch (error) {
        gate.#settle("✗ Failed");
        throw error;
      }
    };
  }

  /** Resolves when released. */
  get released() {
    return this.#released;
  }

  #settle(label: string) {
    this.button.textContent = label;
    this.el.classList.remove("sw-cell--pending");
  }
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
  const notebook = new NotebookRuntime({ ...library, Inputs });
  const gates: Gate[] = [];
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
    let { body, inputs } = cell;
    if (cell.run && body) {
      // The gate is one more input of the cell: until Run, the runtime never calls the body,
      // and once released it calls it once, with the inputs as they are then.
      const gate = new Gate(el, gates);
      gates.push(gate);
      const name = `__sw_run_${cell.id}`;
      notebook.main.define(name, [], () => gate.released);
      const inner = body;
      body = gate.track(function (this: unknown, ...args: unknown[]) {
        return inner.apply(this, args.slice(0, -1));
      });
      inputs = [...(inputs ?? []), name];
    }
    notebook.define(
      { root: el as HTMLDivElement, expanded: [], variables: [] },
      { ...cell, body, inputs } as never,
      cell.inline ? (inlineObserver(page, cell) as never) : undefined,
    );
  }
  return notebook;
}
