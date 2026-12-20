// Inputs.text (and email, tel, url, password), Inputs.textarea and Inputs.search, after Observable
// Inputs' text.js, textarea.js and search.js (ISC licence, Copyright 2021 Observable, Inc.): native
// fields drawn as shadcn/ui's Input and Textarea.
import {
  arrayify,
  type Content,
  dispatchInput,
  form,
  h,
  length,
  maybeLabel,
  newId,
  stringify,
} from "./dom.ts";

type Field = HTMLInputElement | HTMLTextAreaElement;

interface SubmitOptions {
  validate?: (input: Field) => boolean;
  /** A submit button: `true` for "Submit", or its content; the value changes on submit only. */
  submit?: boolean | Content;
}

export interface TextOptions extends SubmitOptions {
  label?: Content;
  value?: string;
  type?: string;
  placeholder?: string;
  pattern?: string;
  spellcheck?: boolean;
  autocomplete?: boolean | string;
  autocapitalize?: boolean | string;
  min?: string | number;
  max?: string | number;
  minlength?: number;
  maxlength?: number;
  required?: boolean;
  datalist?: Iterable<unknown>;
  readonly?: boolean;
  disabled?: boolean;
  width?: number | string;
}

// `false` is a value for these attributes, not their absence.
const truefalse = (v: unknown) => (v == null ? undefined : `${v}`);
const onoff = (v: unknown) =>
  v == null ? undefined : `${v === false ? "off" : v === true ? "on" : v}`;

function maybeDatalist(datalist: Iterable<unknown> | undefined) {
  if (datalist === undefined) return [undefined, undefined] as const;
  const id = newId();
  const list = h("datalist", { id });
  for (const v of arrayify(datalist)) list.append(h("option", { value: stringify(v) }));
  return [list, id] as const;
}

function withWidth(f: HTMLFormElement, width: number | string | undefined) {
  const w = length(width);
  if (w) f.style.setProperty("--sw-input-width", w);
}

/** The text fields' value: as typed, or as last submitted when there is a submit button. */
function createText<V>(
  f: HTMLFormElement,
  input: Field,
  initial: V,
  { validate = (i) => i.checkValidity(), submit }: SubmitOptions,
  after: (button: HTMLButtonElement) => void = (b) => input.after(b),
) {
  let value: string | undefined;
  const content = submit === true ? "Submit" : submit || undefined;
  const button = content
    ? h(
        "button",
        { type: "submit", class: "sw-input-control sw-input-submit", disabled: true },
        content,
      )
    : undefined;
  if (button) after(button);
  input.value = stringify(initial);
  value = validate(input) ? input.value : undefined;
  const update = () => {
    if (!validate(input)) return false;
    value = input.value;
    return true;
  };
  f.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!button) return;
    if (update()) {
      button.disabled = true;
      dispatchInput(f);
    } else input.reportValidity();
  });
  input.addEventListener("input", (event) => {
    if (button) {
      button.disabled = input.value === value;
      event.stopPropagation();
    } else if (!update()) event.stopPropagation();
  });
  return Object.defineProperty(f, "value", {
    get: () => value,
    set(v) {
      input.value = stringify(v);
      update();
    },
  }) as HTMLFormElement & { value: string | undefined };
}

export function text({
  label,
  value = "",
  type = "text",
  placeholder,
  pattern,
  spellcheck,
  autocomplete,
  autocapitalize,
  min,
  max,
  minlength,
  maxlength,
  required = (minlength ?? 0) > 0,
  datalist,
  readonly,
  disabled,
  width,
  ...options
}: TextOptions = {}) {
  const [list, listId] = maybeDatalist(datalist);
  const input = h("input", {
    type,
    class: "sw-input-control sw-input-field",
    name: "text",
    list: listId,
    readonly,
    disabled,
    required,
    min,
    max,
    minlength,
    maxlength,
    pattern,
    spellcheck: truefalse(spellcheck),
    autocomplete: onoff(autocomplete),
    autocapitalize: onoff(autocapitalize),
    placeholder,
  });
  const f = form("text");
  withWidth(f, width);
  const l = maybeLabel(label, input);
  if (l) f.append(l);
  f.append(h("div", { class: "sw-input-row" }, input));
  if (list) f.append(list);
  return createText(f, input, value, options);
}

export const email = (options?: TextOptions) => text({ ...options, type: "email" });
export const tel = (options?: TextOptions) => text({ ...options, type: "tel" });
export const url = (options?: TextOptions) => text({ ...options, type: "url" });
export const password = (options?: TextOptions) => text({ ...options, type: "password" });

export interface TextareaOptions extends SubmitOptions {
  label?: Content;
  value?: string;
  placeholder?: string;
  spellcheck?: boolean;
  autocomplete?: boolean | string;
  autocapitalize?: boolean | string;
  rows?: number;
  minlength?: number;
  maxlength?: number;
  required?: boolean;
  readonly?: boolean;
  disabled?: boolean;
  monospace?: boolean;
  resize?: boolean;
  width?: number | string;
}

export function textarea({
  value = "",
  label,
  placeholder,
  spellcheck,
  autocomplete,
  autocapitalize,
  rows = 3,
  minlength,
  maxlength,
  required = (minlength ?? 0) > 0,
  readonly,
  disabled,
  monospace = false,
  resize = rows < 12,
  width,
  ...options
}: TextareaOptions = {}) {
  const input = h("textarea", {
    class: "sw-input-control sw-input-field sw-input-textarea",
    name: "text",
    readonly,
    disabled,
    required,
    rows,
    minlength,
    maxlength,
    spellcheck: truefalse(spellcheck),
    autocomplete: onoff(autocomplete),
    autocapitalize: onoff(autocapitalize),
    placeholder,
  });
  if (monospace) input.style.fontFamily = "var(--sl-font-mono, var(--font-mono, monospace))";
  if (!resize) input.style.resize = "none";
  const f = form("textarea");
  withWidth(f, width);
  // Ctrl+Enter (⌘ Enter) submits, as Observable's does.
  input.addEventListener("keydown", (event) => {
    if (options.submit && event.key === "Enter" && (event.metaKey || event.ctrlKey))
      f.requestSubmit();
  });
  const l = maybeLabel(label, input);
  if (l) f.append(l);
  const row = h("div", { class: "sw-input-row sw-input-stack" }, input);
  f.append(row);
  return createText(f, input, value, options, (b) => row.append(b));
}

export interface SearchOptions {
  label?: Content;
  locale?: string;
  /** The result count's text. */
  format?: (length: number) => string;
  query?: string;
  placeholder?: string;
  columns?: Iterable<string>;
  spellcheck?: boolean;
  autocomplete?: boolean | string;
  autocapitalize?: boolean | string;
  filter?: (query: string) => (d: unknown) => boolean;
  datalist?: Iterable<unknown>;
  disabled?: boolean;
  /** With no query, the value is every row (true) or none (false). */
  required?: boolean;
  width?: number | string;
}

const iterable = (x: unknown): x is Iterable<unknown> =>
  x != null && typeof (x as Iterable<unknown>)[Symbol.iterator] === "function";

function maybeColumns(data: unknown): string[] | undefined {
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

const escapeRegExp = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
const termFilter = (term: string) => new RegExp(`(?:^|[^\\p{L}-])${escapeRegExp(term)}`, "iu");
const terms = (query: string) =>
  `${query}`
    .split(/\s+/g)
    .filter((t) => t)
    .map(termFilter);

/** Every term matches some value of the row (or the value itself). */
export function searchFilter(query: string) {
  const filters = terms(query);
  return (d: unknown) => {
    if (d == null) return false;
    if (typeof d === "object") {
      const values = Object.values(d as object);
      return filters.every((f) => values.some((v) => f.test(v)));
    }
    return filters.every((f) => f.test(d as string));
  };
}

const columnFilter = (columns: string[]) => (query: string) => {
  const filters = terms(query);
  return (d: unknown) =>
    filters.every((f) => columns.some((c) => f.test((d as Record<string, string>)[c])));
};

export function search(
  data: Iterable<unknown>,
  {
    locale,
    label,
    query = "",
    placeholder = "Search",
    columns,
    spellcheck,
    autocomplete,
    autocapitalize,
    filter,
    datalist,
    disabled,
    required = true,
    width,
    format,
  }: SearchOptions = {},
) {
  const cols = columns === undefined ? maybeColumns(data) : Array.from(columns);
  const pick = filter ?? (cols === undefined ? searchFilter : columnFilter(cols));
  const count = new Intl.NumberFormat(locale ?? "en");
  const show =
    format ?? ((n: number) => `${n === 0 ? "0" : count.format(n)} result${n === 1 ? "" : "s"}`);
  const rows = arrayify(data);
  let value: unknown[] & { columns?: string[] } = [];
  const [list, listId] = maybeDatalist(datalist);
  const input = h("input", {
    type: "search",
    class: "sw-input-control sw-input-field",
    name: "input",
    list: listId,
    disabled,
    spellcheck: truefalse(spellcheck),
    autocomplete: onoff(autocomplete),
    autocapitalize: onoff(autocapitalize),
    placeholder,
  });
  input.value = query;
  // The count is announced as it changes.
  const output = h("output", { class: "sw-input-count", name: "output", "aria-live": "polite" });
  const f = form("search");
  withWidth(f, width);
  const l = maybeLabel(label, input);
  // Without a label the field is named by its placeholder's text.
  if (!l && placeholder) input.setAttribute("aria-label", placeholder);
  if (l) f.append(l);
  f.append(h("div", { class: "sw-input-row" }, input, output));
  if (list) f.append(list);
  const run = () => {
    value = input.value || required ? rows.filter(pick(input.value)) : [];
    if (cols !== undefined) value.columns = cols;
    output.value = show(value.length);
  };
  input.addEventListener("input", run);
  run();
  return Object.defineProperties(f, {
    value: { get: () => value },
    query: {
      get: () => query,
      set(v) {
        query = input.value = stringify(v);
        run();
      },
    },
  }) as HTMLFormElement & { value: unknown[]; query: string };
}
