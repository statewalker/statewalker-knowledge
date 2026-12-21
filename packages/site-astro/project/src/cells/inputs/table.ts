// Inputs.table, after Observable Inputs' table.js (ISC licence, Copyright 2021 Observable, Inc.):
// rows shown as they scroll into view, sorted by a column's header, selected by checkboxes (or
// radios). Unlike Observable's, every control is named and reachable by keyboard: the selection
// boxes ("Select all rows", "Select row <n>") and the headers, which are buttons with aria-sort.
import { ascending, defined, descending } from "./chooser.ts";
import {
  arrayify,
  type Content,
  formatDate,
  formatLocaleAuto,
  h,
  length,
  maybeColumns,
} from "./dom.ts";

/** A row's height in pixels, for the default height and the lazy rows (shadcn's rows are taller). */
const rowHeight = 33;

type Row = Record<string, unknown>;
type Format = (value: unknown, i: number, data: unknown) => Content;

export interface TableOptions {
  columns?: Iterable<string>;
  value?: unknown;
  /** With nothing selected, the value is every row (true) or none (false). */
  required?: boolean;
  sort?: string;
  reverse?: boolean;
  format?: Record<string, Format>;
  locale?: string;
  align?: Record<string, "left" | "right" | "center">;
  header?: Record<string, Content>;
  rows?: number;
  height?: number | string;
  maxHeight?: number | string;
  width?: Record<string, number | string> | number | string;
  maxWidth?: number | string;
  multiple?: boolean;
  select?: boolean;
  layout?: "fixed" | "auto";
}

type TableForm = HTMLFormElement & { value: unknown };

export function table(
  data: Iterable<unknown> | PromiseLike<Iterable<unknown>>,
  options: TableOptions = {},
) {
  const { rows = 11.5, height, width = {}, maxWidth } = options;
  const maxHeight =
    options.maxHeight ?? (height === undefined ? (rows + 1) * rowHeight - 1 : undefined);
  const root = h("form", { class: "sw-input sw-input-table not-content" }) as TableForm;
  root.addEventListener("submit", (event) => event.preventDefault());
  const style = root.style;
  const set = (name: string, v: number | string | undefined) => {
    const l = length(v);
    if (l) style.setProperty(name, l);
  };
  set("height", height);
  set("max-height", maxHeight);
  if (typeof width === "string" || typeof width === "number") set("width", width);
  set("max-width", maxWidth);
  // The form is returned at once and the table drawn when the data comes: a cell may pass a
  // promise without awaiting it.
  if (data && typeof (data as PromiseLike<unknown>).then === "function") {
    Object.defineProperty(root, "value", {
      configurable: true,
      set() {
        throw new Error("cannot set value while data is unresolved");
      },
    });
    Promise.resolve(data).then((d) => initialize(root, d, options));
  } else initialize(root, data as Iterable<unknown>, options);
  return root;
}

function initialize(root: TableForm, data: Iterable<unknown>, options: TableOptions) {
  const {
    value: initial,
    required = true,
    sort,
    reverse = false,
    locale,
    header,
    rows = 11.5,
    width = {},
    multiple = true,
    select: selectable = true,
  } = options;
  const columns =
    options.columns === undefined
      ? (maybeColumns(data) ?? columnsOf(data))
      : arrayify(options.columns);
  const layout = options.layout ?? (columns.length >= 12 ? "auto" : "fixed");
  const format = formatOf(options.format, data, columns, locale);
  const align = alignOf(options.align, data, columns);
  const widths = typeof width === "object" ? width : {};

  let array: unknown[] = [];
  let index: number[] = [];
  let iterator: Iterator<unknown> | undefined = data[Symbol.iterator]();
  let iterindex = 0; // rows read from the iterator; -1 once materialized
  let N = lengthOf(data); // the number of rows, once known
  let value: unknown;

  // Rows are read from the data only as far as they are shown, until something needs them all.
  function materialize() {
    if (iterindex >= 0) {
      iterindex = -1;
      iterator = undefined;
      array = arrayify(data);
      index = array.map((_, i) => i);
      N = index.length;
    }
  }
  function minLengthOf(n: number) {
    n = Math.floor(n);
    if (N !== undefined) return Math.min(N, n);
    if (n <= iterindex) return n;
    while (n > iterindex) {
      const next = (iterator as Iterator<unknown>).next();
      if (next.done) {
        N = iterindex;
        return N;
      }
      index.push(iterindex++);
      array.push(next.value);
    }
    return iterindex;
  }
  let shown = minLengthOf(rows * 2);

  let sortColumn: number | undefined;
  let descendingOrder = false;
  let selected = new Set<number>();
  let anchor: number | undefined;
  let head: number | undefined;
  const boxes = new Map<number, HTMLInputElement>(); // drawn rows' boxes, by data index

  const all = selectable
    ? h("input", {
        type: "checkbox",
        class: "sw-input-control",
        "aria-label": multiple ? "Select all rows" : "Clear the selection",
        disabled: !multiple,
      })
    : undefined;
  all?.addEventListener("click", () => {
    materialize();
    if (all.checked) {
      selected = new Set(index);
      for (const box of boxes.values()) box.checked = true;
    } else {
      for (const i of selected) unselect(i);
      anchor = head = undefined;
    }
    reinput();
  });
  const headers = columns.map((column, j) => {
    const button = h(
      "button",
      { type: "button", class: "sw-input-sort", title: column },
      header && column in header ? header[column] : column,
      h("span", { class: "sw-input-order", "aria-hidden": "true" }),
    );
    const th = h("th", { scope: "col" }, button);
    const w = length(widths[column]);
    if (w) th.style.width = w;
    if (align[column]) th.style.textAlign = align[column];
    button.addEventListener("click", (event) =>
      resort(j, event.metaKey || event.ctrlKey, event.altKey),
    );
    return th;
  });
  const theadRow = h("tr", {}, h("th", { class: "sw-input-select" }, all), ...headers);
  const tbody = h("tbody");
  const tableEl = h(
    "table",
    {},
    h("thead", {}, minLengthOf(1) || columns.length ? theadRow : null),
    tbody,
  );
  tableEl.style.tableLayout = layout;
  root.append(tableEl);

  function appendRows(from: number, to: number) {
    // Rows not read yet come straight from the iterator (data of a known length is not copied
    // until something needs it all); the rest through the index, in the sorted order.
    if (iterindex === from) {
      for (let i = from; i < to; ++i) appendRow((iterator as Iterator<unknown>).next().value, i);
      iterindex = to;
    } else for (let k = from; k < to; ++k) appendRow(array[index[k] as number], index[k] as number);
  }
  function appendRow(d: unknown, i: number) {
    let box: HTMLInputElement | undefined;
    if (selectable) {
      box = h("input", {
        type: multiple ? "checkbox" : "radio",
        class: "sw-input-control",
        name: multiple ? undefined : "radio",
        value: i,
        "aria-label": `Select row ${i + 1}`,
      });
      box.checked = selected.has(i);
      box.addEventListener("click", (event) => reselect(i, event.shiftKey));
      boxes.set(i, box);
    }
    const tr = h("tr", {}, h("td", { class: "sw-input-select" }, box));
    for (const column of columns) {
      const td = h("td");
      if (align[column]) td.style.textAlign = align[column];
      const v = d == null ? undefined : (d as Row)[column];
      if (defined(v)) {
        const shown = (format[column] as Format)(v, i, data);
        td.append(shown instanceof Node ? shown : document.createTextNode(`${shown}`));
      }
      tr.append(td);
    }
    tbody.append(tr);
  }

  function unselect(i: number) {
    const box = boxes.get(i);
    if (box) box.checked = false;
    selected.delete(i);
  }
  function select(i: number) {
    const box = boxes.get(i);
    if (box) box.checked = true;
    selected.add(i);
  }
  function* range(a: number, b: number) {
    materialize();
    let x = index.indexOf(a);
    let y = index.indexOf(b);
    if (x > y) [x, y] = [y, x];
    while (x <= y) yield index[x++] as number;
  }
  function reselect(i: number, shift: boolean) {
    materialize();
    if (!multiple) {
      for (const k of selected) unselect(k);
      select(i);
    } else if (shift) {
      if (anchor === undefined) anchor = selected.size ? [...selected][0] : index[0];
      else for (const k of range(anchor as number, head as number)) unselect(k);
      head = i;
      for (const k of range(anchor as number, head)) select(k);
    } else {
      anchor = head = i;
      if (selected.has(i)) {
        unselect(i);
        anchor = head = undefined;
      } else select(i);
    }
    reinput();
  }

  // Sorts by column `j`: again on the same column reverses, Ctrl/⌘ on it unsorts, Alt starts
  // descending (Observable's gestures).
  function resort(j: number, unsort: boolean, alt: boolean) {
    materialize();
    let compare: (a: number, b: number) => number;
    if (sortColumn === j && unsort) {
      sortColumn = undefined;
      descendingOrder = false;
      compare = ascending as (a: number, b: number) => number;
    } else {
      descendingOrder = sortColumn === j ? !descendingOrder : alt;
      sortColumn = j;
      const order = descendingOrder ? descending : ascending;
      const column = columns[j] as string;
      compare = (a, b) => order((array[a] as Row)?.[column], (array[b] as Row)?.[column]);
    }
    headers.forEach((th, k) => {
      const on = k === sortColumn;
      if (on) th.setAttribute("aria-sort", descendingOrder ? "descending" : "ascending");
      else th.removeAttribute("aria-sort");
      (th.querySelector(".sw-input-order") as HTMLElement).textContent = on
        ? descendingOrder
          ? "▾"
          : "▴"
        : "";
    });
    index.sort(compare);
    selected = new Set(Array.from(selected).sort(compare));
    root.scrollTo(root.scrollLeft, 0);
    tbody.replaceChildren();
    boxes.clear();
    shown = minLengthOf(rows * 2);
    appendRows(0, shown);
    anchor = head = undefined;
    reinput();
  }

  function reinput() {
    value = undefined; // computed when read
    if (!all) return;
    all.disabled = !multiple && !selected.size;
    all.indeterminate = multiple && selected.size > 0 && selected.size !== N;
    all.checked = selected.size > 0;
  }

  root.addEventListener("scroll", () => {
    if (
      root.scrollHeight - root.scrollTop < rows * rowHeight * 1.5 &&
      shown < minLengthOf(shown + 1)
    ) {
      const from = shown;
      shown = minLengthOf(shown + rows);
      appendRows(from, shown);
    }
  });

  if (sort === undefined && reverse) {
    materialize();
    index.reverse();
  }
  if (initial !== undefined) {
    materialize();
    if (multiple) {
      const values = new Set(initial as Iterable<unknown>);
      selected = new Set(index.filter((i) => values.has(array[i])));
    } else {
      const i = array.indexOf(initial);
      selected = i < 0 ? new Set() : new Set([i]);
    }
    reinput();
  }
  if (minLengthOf(1)) appendRows(0, shown);
  else
    tbody.append(
      h("tr", {}, h("td", { class: "sw-input-empty", colspan: columns.length + 1 }, "No results.")),
    );
  if (sort !== undefined) {
    const j = columns.indexOf(sort);
    if (j >= 0) {
      if (reverse) sortColumn = j; // resort on the sorted column reverses it
      resort(j, false, false);
    }
  }

  Object.defineProperty(root, "value", {
    configurable: true,
    get() {
      if (value === undefined) {
        materialize();
        if (multiple) {
          const v = Array.from(
            required && selected.size === 0 ? index : selected,
            (i) => array[i],
          ) as unknown[] & { columns?: string[] };
          v.columns = columns;
          value = v;
        } else if (selected.size) value = array[[...selected][0] as number];
        else value = null;
      }
      return value;
    },
    set(v) {
      materialize();
      let selection: Set<number>;
      if (multiple) {
        const values = new Set(v as Iterable<unknown>);
        selection = new Set(index.filter((i) => values.has(array[i])));
      } else {
        const i = array.indexOf(v);
        selection = i < 0 ? new Set() : new Set([i]);
      }
      for (const i of [...selected]) if (!selection.has(i)) unselect(i);
      for (const i of selection) if (!selected.has(i)) select(i);
      reinput();
    },
  });
}

function formatOf(
  base: Record<string, Format> = {},
  data: Iterable<unknown>,
  columns: string[],
  locale: string | undefined,
) {
  const format: Record<string, Format> = Object.create(null);
  const auto = formatLocaleAuto(locale);
  const number = (v: unknown) => (v === 0 ? "0" : (v as number).toLocaleString(locale ?? "en"));
  for (const column of columns) {
    if (column in base) format[column] = base[column] as Format;
    else {
      const t = typeOf(data, column);
      format[column] = t === "number" ? number : t === "date" ? (v) => formatDate(v as Date) : auto;
    }
  }
  return format;
}

function alignOf(
  base: Record<string, "left" | "right" | "center"> = {},
  data: Iterable<unknown>,
  columns: string[],
) {
  const align: Record<string, "left" | "right" | "center"> = Object.create(null);
  for (const column of columns) {
    if (column in base) align[column] = base[column] as "left" | "right" | "center";
    else if (typeOf(data, column) === "number") align[column] = "right";
  }
  return align;
}

interface ArrowLike {
  getChild: unknown;
  toArray: unknown;
  schema: { fields: { name: string; type: { typeId: number; unit?: number } }[] };
}
const isArrowTable = (v: unknown): v is ArrowLike => {
  const t = v as ArrowLike;
  return (
    typeof t.getChild === "function" &&
    typeof t.toArray === "function" &&
    !!t.schema &&
    Array.isArray(t.schema.fields)
  );
};

function typeOf(data: Iterable<unknown>, column: string): "number" | "date" | undefined {
  if (isArrowTable(data)) {
    const field = data.schema.fields.find((d) => d.name === column);
    switch (field?.type.typeId) {
      case 8: // Date
      case 10: // Timestamp
        return field.type.unit === 1 ? "date" : "number";
      case 2: // Int
      case 3: // Float
      case 7: // Decimal
      case 9: // Time
        return "number";
    }
    return undefined;
  }
  for (const d of data) {
    if (d == null) continue;
    const v = (d as Row)[column];
    if (v == null) continue;
    if (typeof v === "number") return "number";
    if (v instanceof Date) return "date";
    return undefined;
  }
  return undefined;
}

function lengthOf(data: unknown): number | undefined {
  const d = data as { length?: unknown; size?: unknown; numRows?: () => number };
  if (typeof d.length === "number") return d.length;
  if (typeof d.size === "number") return d.size;
  if (typeof d.numRows === "function") return d.numRows();
  return undefined;
}

function columnsOf(data: Iterable<unknown>) {
  const columns = new Set<string>();
  for (const row of data) for (const name in row as object) columns.add(name);
  return Array.from(columns);
}
