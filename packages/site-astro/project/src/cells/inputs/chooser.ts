// The choosers' shared half (radio, checkbox, select), after Observable Inputs' chooser.js (ISC
// licence, Copyright 2021 Observable, Inc.): the options' order and values, the value's getter
// and setter, and `change` passed on as `input`.
import { arrayify, type Content, dispatchInput, formatLocaleAuto } from "./dom.ts";

export type Accessor<T> = (d: unknown, i: number, data: unknown[]) => T;
type Sort = (a: unknown, b: unknown) => number;

export interface ChooserOptions {
  label?: Content;
  locale?: string;
  keyof?: Accessor<unknown>;
  valueof?: Accessor<unknown>;
  format?: Accessor<Content>;
  key?: unknown;
  value?: unknown;
  /** `true` for several values (a select shows up to ten rows), a number for that many rows. */
  multiple?: boolean | number;
  disabled?: boolean | Iterable<unknown>;
  sort?: boolean | "ascending" | "descending" | Sort;
  unique?: boolean;
  width?: number | string;
}

/** What a chooser draws: its form and one control per option, in the options' order. */
export interface Rendered {
  form: HTMLFormElement;
  controls: (HTMLInputElement | HTMLOptionElement)[];
}

export interface RenderContext {
  data: unknown[];
  index: number[];
  selected: (i: number) => boolean;
  /** Whether option `i` is disabled; `all` when the whole widget is. */
  disabled: (i: number) => boolean;
  all: boolean;
  format: Accessor<Content>;
  multiple: boolean;
  size: number | undefined;
  options: ChooserOptions;
}

// Missing values last, as Observable's sort.js orders them.
export const defined = (x: unknown) => +(x != null && !Number.isNaN(x));
const compare = (a: unknown, b: unknown) => {
  const x = a as number;
  const y = b as number;
  return x < y ? -1 : x > y ? 1 : x >= y ? 0 : Number.NaN;
};
export const ascending: Sort = (a, b) => defined(b) - defined(a) || compare(a, b);
export const descending: Sort = (a, b) => defined(b) - defined(a) || compare(b, a);

function maybeSort(sort: ChooserOptions["sort"]): Sort | undefined {
  if (sort === undefined || sort === false) return undefined;
  if (sort === true || sort === "ascending") return ascending;
  if (sort === "descending") return descending;
  if (typeof sort === "function") return sort;
  throw new TypeError("sort is not a function");
}

const intern = (x: unknown) => (x !== null && typeof x === "object" ? x.valueOf() : x);
const isOn = (e: HTMLInputElement | HTMLOptionElement) =>
  e instanceof HTMLOptionElement ? e.selected : e.checked;
const setOn = (e: HTMLInputElement | HTMLOptionElement, on: boolean) => {
  if (e instanceof HTMLOptionElement) e.selected = on;
  else e.checked = on;
};

/**
 * Makes a chooser. `fixedMultiple` is the radio's and checkbox's (false, true); a select takes it
 * from its options. `keepOnUnknown`: a single value no option has leaves the choice (radios, as a
 * RadioNodeList does), else clears it (a select, as its `value` does).
 */
export function createChooser(
  fixedMultiple: boolean | undefined,
  keepOnUnknown: boolean,
  render: (context: RenderContext) => Rendered,
) {
  return function chooser(data: Iterable<unknown>, options: ChooserOptions = {}) {
    const isMap = data instanceof Map;
    const {
      locale,
      keyof = isMap ? (d) => (d as [unknown])[0] : (d) => d,
      valueof = isMap ? (d) => (d as [unknown, unknown])[1] : (d) => d,
      key,
      disabled = false,
      unique,
    } = options;
    const show = formatLocaleAuto(locale);
    const format = options.format ?? ((d, i, all) => show(keyof(d, i, all)));
    if (typeof keyof !== "function") throw new TypeError("keyof is not a function");
    if (typeof valueof !== "function") throw new TypeError("valueof is not a function");
    if (typeof format !== "function") throw new TypeError("format is not a function");
    const sort = maybeSort(options.sort);
    let multiple: boolean | number = fixedMultiple ?? options.multiple ?? false;
    let size: number | undefined = +multiple;
    let { value } = options;
    if (value === undefined && key !== undefined && isMap)
      value =
        size > 0
          ? Array.from(key as Iterable<unknown>, (k) => (data as Map<unknown, unknown>).get(k))
          : (data as Map<unknown, unknown>).get(key);
    const all = arrayify(data);
    let keys = all.map((d, i) => [keyof(d, i, all), i] as const);
    if (sort) keys.sort(([a], [b]) => sort(a, b));
    if (unique) keys = [...new Map(keys.map((o) => [intern(o[0]), o])).values()];
    const index = keys.map(([, i]) => i);
    if (multiple === true) size = Math.max(1, Math.min(10, index.length));
    else if (size > 0) multiple = true;
    else {
      multiple = false;
      size = undefined;
    }
    const valueAt = (i: number) => valueof(all[i], i, all);

    const chosen = new Set(
      value === undefined ? [] : multiple ? arrayify(value as Iterable<unknown>) : [value],
    );
    const off =
      typeof disabled === "boolean" ? undefined : new Set(arrayify(disabled as Iterable<unknown>));
    const { form, controls } = render({
      data: all,
      index,
      selected: (i) => chosen.has(valueAt(i)),
      disabled: (i) => (off ? off.has(valueAt(i)) : false),
      all: disabled === true,
      format,
      multiple,
      size,
      options,
    });
    const f = form as HTMLFormElement & { value: unknown };

    const read = () => {
      const on = controls.filter(isOn).map((e) => valueAt(+e.value));
      value = multiple ? on : (on[0] ?? null);
    };
    // A script that changes an option fires only `change`: pass it on as `input` until a person
    // gives one (Observable's behaviour).
    const relay = () => dispatchInput(f);
    f.addEventListener("change", relay);
    f.addEventListener("input", (event) => {
      if (event.isTrusted) f.removeEventListener("change", relay);
      read();
    });
    read();
    return Object.defineProperty(f, "value", {
      get: () => value,
      set(v) {
        if (multiple) {
          const want = new Set(v as Iterable<unknown>);
          for (const e of controls) setOn(e, want.has(valueAt(+e.value)));
        } else {
          // `Inputs.form` sets its choosers to undefined when given a partial value.
          const at = index.find((i) => v === valueAt(i));
          if (at !== undefined) for (const e of controls) setOn(e, +e.value === at);
          else if (!keepOnUnknown) {
            // A single select with no option selected picks its first again: empty it as its
            // `value` does.
            const owner = controls[0]?.parentElement;
            if (owner instanceof HTMLSelectElement) owner.selectedIndex = -1;
            else for (const e of controls) setOn(e, false);
          }
        }
        read();
      },
    });
  };
}
