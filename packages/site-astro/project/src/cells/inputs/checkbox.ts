// Inputs.radio, Inputs.checkbox and Inputs.toggle, after Observable Inputs' (ISC licence,
// Copyright 2021 Observable, Inc.): native radios and checkboxes, so keyboard and screen readers
// work as on any form, styled by the kit's tokens.
import {
  arrayify,
  type Content,
  dispatchInput,
  form,
  formatLocaleAuto,
  h,
  maybeLabel,
} from "./dom.ts";

type Accessor<T> = (d: unknown, i: number, data: unknown[]) => T;
type Sort = (a: unknown, b: unknown) => number;

export interface ChooserOptions {
  label?: Content;
  locale?: string;
  keyof?: Accessor<unknown>;
  valueof?: Accessor<unknown>;
  format?: Accessor<Content>;
  key?: unknown;
  value?: unknown;
  disabled?: boolean | Iterable<unknown>;
  sort?: boolean | "ascending" | "descending" | Sort;
  unique?: boolean;
}

// Missing values last, as Observable's sort.js orders them.
const defined = (x: unknown) => +(x != null && !Number.isNaN(x));
const compare = (a: unknown, b: unknown) => {
  const x = a as number;
  const y = b as number;
  return x < y ? -1 : x > y ? 1 : x >= y ? 0 : Number.NaN;
};
const ascending: Sort = (a, b) => defined(b) - defined(a) || compare(a, b);
const descending: Sort = (a, b) => defined(b) - defined(a) || compare(b, a);

function maybeSort(sort: ChooserOptions["sort"]): Sort | undefined {
  if (sort === undefined || sort === false) return undefined;
  if (sort === true || sort === "ascending") return ascending;
  if (sort === "descending") return descending;
  if (typeof sort === "function") return sort;
  throw new TypeError("sort is not a function");
}

const intern = (x: unknown) => (x !== null && typeof x === "object" ? x.valueOf() : x);

function createChooser(multiple: boolean, type: "radio" | "checkbox") {
  return function chooser(data: Iterable<unknown>, options: ChooserOptions = {}) {
    const isMap = data instanceof Map;
    const {
      label,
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
    let { value } = options;
    if (value === undefined && key !== undefined && isMap)
      value = multiple
        ? Array.from(key as Iterable<unknown>, (k) => (data as Map<unknown, unknown>).get(k))
        : (data as Map<unknown, unknown>).get(key);
    const all = arrayify(data);
    let keys = all.map((d, i) => [keyof(d, i, all), i] as const);
    if (sort) keys.sort(([a], [b]) => sort(a, b));
    if (unique) keys = [...new Map(keys.map((o) => [intern(o[0]), o])).values()];
    const index = keys.map(([, i]) => i);
    const valueAt = (i: number) => valueof(all[i], i, all);

    const selected = new Set(
      value === undefined ? [] : multiple ? arrayify(value as Iterable<unknown>) : [value],
    );
    const off =
      typeof disabled === "boolean" ? undefined : new Set(arrayify(disabled as Iterable<unknown>));
    const f = form(type) as HTMLFormElement & { value: unknown };
    const l = maybeLabel(label);
    const group = h("div", {
      class: "sw-input-options",
      role: type === "radio" ? "radiogroup" : "group",
      "aria-labelledby": l?.id,
    });
    const inputs = index.map((i) => {
      const input = h("input", {
        type,
        class: "sw-input-control",
        name: "input",
        value: i,
        checked: selected.has(valueAt(i)),
        disabled: off ? off.has(valueAt(i)) : (disabled as boolean),
      });
      group.append(h("label", { class: "sw-input-option" }, input, format(all[i], i, all)));
      return input;
    });
    if (l) f.append(l);
    f.append(group);

    const read = () => {
      const on = inputs.filter((e) => e.checked).map((e) => valueAt(+e.value));
      value = multiple ? on : (on[0] ?? null);
    };
    // A script that checks an option fires only `change`: pass it on as `input` until a person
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
          for (const e of inputs) e.checked = want.has(valueAt(+e.value));
        } else {
          // A value no option has leaves the choice as it is, as Observable's does
          // (`Inputs.form` sets its radios to undefined when given a partial value).
          const at = index.find((i) => v === valueAt(i));
          if (at !== undefined) for (const e of inputs) e.checked = +e.value === at;
        }
        read();
      },
    });
  };
}

export const radio = createChooser(false, "radio");
export const checkbox = createChooser(true, "checkbox");

export interface ToggleOptions {
  label?: Content;
  value?: unknown;
  /** The values for on and off, in that order: `true` and `false` without it. */
  values?: [unknown, unknown];
  disabled?: boolean;
}

/** A switch: a native checkbox with `role="switch"`, so it is announced as on or off. */
export function toggle({ label, value, values, disabled }: ToggleOptions = {}) {
  const input = h("input", {
    type: "checkbox",
    role: "switch",
    class: "sw-input-control sw-input-switch",
    name: "input",
    disabled,
  });
  const f = form("toggle") as HTMLFormElement & { value: unknown };
  const l = maybeLabel(label, input);
  if (l) f.append(l);
  f.append(input);
  Object.defineProperty(f, "value", {
    get: () => (values === undefined ? input.checked : values[input.checked ? 0 : 1]),
    set(v) {
      input.checked = values === undefined ? !!v : v === values[0];
    },
  });
  if (value !== undefined) f.value = value;
  return f;
}
