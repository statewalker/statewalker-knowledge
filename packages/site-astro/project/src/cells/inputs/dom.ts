// Helpers shared by the kit's Inputs: elements, labels, events and formatting, after Observable
// Inputs' own (github.com/observablehq/inputs, ISC licence, Copyright 2021 Observable, Inc.).

/** What a widget shows: text, or a node a cell built. */
export type Content = string | Node;

/** Makes an element with attributes and children; `undefined`/`false` attributes are left out. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number | boolean | undefined> = {},
  ...children: (Content | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    e.setAttribute(name, value === true ? "" : String(value));
  }
  for (const c of children) if (c != null && c !== false) e.append(c);
  return e;
}

let nextId = 0;
/** An id unique in the page, for `<label for>`. */
export const newId = () => `sw-input-${++nextId}`;

/**
 * A widget's form: Enter in a field never submits (and so never reloads) the page. `not-content`
 * keeps Starlight's prose spacing (a top margin on each sibling) out of the widget.
 */
export function form(kind: string): HTMLFormElement {
  const f = h("form", { class: `sw-input sw-input-${kind} not-content` });
  f.addEventListener("submit", (event) => event.preventDefault());
  return f;
}

/**
 * The widget's label. With a control it names it (`<label for>`); without one it is the caption of
 * a group, which names the group through `aria-labelledby`.
 */
export function maybeLabel(label: Content | undefined, control?: HTMLElement) {
  if (label == null || label === "") return undefined;
  const e = h("label", { class: "sw-input-label", id: newId() }, label);
  if (control) e.htmlFor = control.id ||= newId();
  return e;
}

/** Tells the cells reading the widget that its value changed. */
export function dispatchInput(target: EventTarget) {
  target.dispatchEvent(new Event("input", { bubbles: true }));
}

/** A CSS length: a number is pixels. */
export const length = (x: number | string | undefined) =>
  x == null ? undefined : typeof x === "number" ? `${x}px` : x;

/** A machine value as text (an option's `value` attribute). */
export const stringify = (x: unknown) => (x == null ? "" : `${x}`);

/** How a value is shown: numbers and dates in the locale, the rest as text. */
export function formatLocaleAuto(locale = "en") {
  return (value: unknown): string =>
    value == null
      ? ""
      : typeof value === "number"
        ? value === 0
          ? "0" // negative zero too
          : value.toLocaleString(locale)
        : value instanceof Date
          ? formatDate(value)
          : `${value}`;
}

/** ISO 8601, shortened as isoformat does: no zero time, seconds or milliseconds. */
export function formatDate(date: Date) {
  if (Number.isNaN(+date)) return "Invalid Date";
  const iso = date.toISOString();
  return iso
    .replace(/T00:00:00\.000Z$/, "")
    .replace(/:00\.000Z$/, "Z")
    .replace(/\.000Z$/, "Z");
}

/** An iterable as an array (a Map gives its entries). */
export const arrayify = <T>(data: Iterable<T> | ArrayLike<T>): T[] =>
  Array.isArray(data) ? data : Array.from(data as Iterable<T>);

const iterable = (x: unknown): x is Iterable<unknown> =>
  x != null && typeof (x as Iterable<unknown>)[Symbol.iterator] === "function";

/** A table's column names, as d3-dsv, Apache Arrow and Arquero give them. */
export function maybeColumns(data: unknown): string[] | undefined {
  const d = data as {
    columns?: unknown;
    schema?: { fields?: Iterable<{ name: string }> };
    columnNames?: () => string[];
  };
  if (iterable(d.columns)) return Array.from(d.columns as Iterable<string>);
  if (d.schema && iterable(d.schema.fields)) return Array.from(d.schema.fields, (f) => f.name);
  if (typeof d.columnNames === "function") return d.columnNames();
  return undefined;
}
