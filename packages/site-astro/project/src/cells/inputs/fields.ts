// Inputs.date, Inputs.datetime, Inputs.color and Inputs.file, after Observable Inputs' date.js,
// color.js and file.js (ISC licence, Copyright 2021 Observable, Inc.): native pickers, drawn as
// shadcn/ui's Input, sharing the text fields' value and submit handling.
import { type Content, form, h, maybeLabel, newId } from "./dom.ts";
import { createText, type Field, maybeDatalist, type SubmitOptions, withWidth } from "./text.ts";

/** ISO 8601 as isoformat's parse reads it: anything else is no date. */
const isoPattern =
  /^(?:[-+]\d{2})?\d{4}(?:-\d{2}(?:-\d{2})?)?(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?(?:Z|[-+]\d{2}:?\d{2})?)?$/;

function coerce(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(+value) ? null : value;
  if (typeof value === "string") return isoPattern.test(value) ? new Date(value) : null;
  if (value == null) return null;
  const n = +(value as number);
  return Number.isNaN(n) ? null : new Date(n);
}
const formatDate = (value: unknown) => {
  const d = coerce(value);
  return d ? d.toISOString().slice(0, 10) : d;
};
// datetime-local is local time without a zone: shift by the offset before taking ISO's digits.
const formatDatetime = (value: unknown) => {
  const d = coerce(value);
  return d ? new Date(+d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : d;
};

export interface DateOptions extends SubmitOptions {
  label?: Content;
  value?: unknown;
  min?: unknown;
  max?: unknown;
  required?: boolean;
  readonly?: boolean;
  disabled?: boolean;
  width?: number | string;
}

function createDate(
  { label, min, max, required, readonly, disabled, width, value, ...options }: DateOptions,
  type: "date" | "datetime-local",
) {
  const format = type === "date" ? formatDate : formatDatetime;
  const input = h("input", {
    type,
    class: "sw-input-control sw-input-field sw-input-date",
    name: "date",
    readonly,
    disabled,
    required,
    min: format(min) ?? undefined,
    max: format(max) ?? undefined,
  });
  const f = form(type === "date" ? "date" : "datetime");
  withWidth(f, width);
  const l = maybeLabel(label, input);
  if (l) f.append(l);
  f.append(h("div", { class: "sw-input-row" }, input));
  // datetime-local has no valueAsDate: read it as local time through the Date constructor.
  const get =
    type === "date"
      ? (i: Field) => (i as HTMLInputElement).valueAsDate
      : (i: Field) => (i.value ? new Date(i.value) : null);
  return createText<Date | null>(f, input, coerce(value), options, {
    get,
    set: (i, v) => {
      i.value = format(v) ?? "";
    },
    same: (i, v) => +(get(i) as Date) === +(v as Date),
  });
}

export const date = (options: DateOptions = {}) => createDate(options, "date");
export const datetime = (options: DateOptions = {}) => createDate(options, "datetime-local");

export interface ColorOptions extends SubmitOptions {
  label?: Content;
  value?: string;
  required?: boolean;
  datalist?: Iterable<unknown>;
  readonly?: boolean;
  disabled?: boolean;
  width?: number | string;
}

/** A colour well beside its hex value, which is announced as it changes. */
export function color({
  label,
  value,
  required,
  datalist,
  readonly,
  disabled,
  width,
  ...options
}: ColorOptions = {}) {
  const [list, listId] = maybeDatalist(datalist);
  const input = h("input", {
    type: "color",
    class: "sw-input-control sw-input-color",
    name: "text",
    value,
    list: listId,
    readonly,
    disabled,
    required,
  });
  const f = form("color");
  withWidth(f, width);
  const l = maybeLabel(label, input);
  input.id ||= newId();
  const output = h("output", { class: "sw-input-count", for: input.id });
  output.value = input.value;
  input.addEventListener("input", () => {
    output.value = input.value;
  });
  const swatch = h("div", { class: "sw-input-row sw-input-swatch" }, input, output);
  if (l) f.append(l);
  f.append(swatch);
  if (list) f.append(list);
  return createText(f, input, value, options, {
    after: (b) => swatch.append(b),
    // A colour set from code shows its hex value too.
    set: (i, v) => {
      i.value = v == null ? "" : `${v}`;
      output.value = i.value;
    },
  });
}

export interface FileOptions {
  label?: Content;
  required?: boolean;
  accept?: string;
  capture?: string;
  multiple?: boolean;
  disabled?: boolean;
  width?: number | string;
  transform?: (file: File) => unknown;
  validate?: (input: Field) => boolean;
}

/** A file picker: its value is the file (or files) chosen, through `transform`. */
export function file({
  label,
  required,
  accept,
  capture,
  multiple,
  disabled,
  width,
  transform = (f: File) => f,
  validate,
}: FileOptions = {}) {
  const input = h("input", {
    type: "file",
    class: "sw-input-control sw-input-field sw-input-file",
    name: "file",
    disabled,
    required,
    accept,
    capture,
    multiple,
  });
  const f = form("file");
  withWidth(f, width);
  const l = maybeLabel(label, input);
  if (l) f.append(l);
  f.append(h("div", { class: "sw-input-row" }, input));
  return createText<unknown>(
    f,
    input,
    undefined,
    { validate },
    {
      get: (i) => {
        const files = (i as HTMLInputElement).files ?? [];
        return multiple
          ? Array.from(files, (x) => transform(x))
          : files.length
            ? transform(files[0] as File)
            : null;
      },
      set: () => {}, // a script cannot choose files
      same: () => false,
    },
  );
}
