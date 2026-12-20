// Inputs.range and Inputs.number, after Observable Inputs' range.js (ISC licence, Copyright 2021
// Observable, Inc.): a number field, beside a slider for a range; both carry the label's name.
import { type Content, form, h, length, maybeLabel } from "./dom.ts";

const epsilon = 1e-6;
const identity = (x: number) => x;
const negate = (x: number) => -x;
const square = (x: number) => x * x;

type Transform = ((x: number) => number) & { invert?: (x: number) => number };

export interface RangeOptions {
  label?: Content;
  value?: number;
  step?: number;
  format?: (x: number) => string;
  transform?: Transform;
  invert?: (x: number) => number;
  placeholder?: string;
  validate?: (input: HTMLInputElement) => boolean;
  disabled?: boolean;
  width?: number | string;
}

/** A number without its trailing zeros (Observable's formatTrim). */
export function formatTrim(value: number) {
  const s = value.toString();
  const n = s.length;
  let i0 = -1;
  let i1 = 0;
  out: for (let i = 1; i < n; ++i) {
    switch (s[i]) {
      case ".":
        i0 = i1 = i;
        break;
      case "0":
        if (i0 === 0) i0 = i;
        i1 = i;
        break;
      default:
        if (!+(s[i] as string)) break out;
        if (i0 > 0) i0 = 0;
        break;
    }
  }
  return i0 > 0 ? s.slice(0, i0) + s.slice(i1 + 1) : s;
}

function solve(f: (x: number) => number, y: number, x0: number) {
  let steps = 100;
  let delta: number;
  let x = x0 === undefined ? 0 : +x0;
  do {
    const f0 = f(x);
    let f1 = f(x + epsilon);
    if (f0 === f1) f1 = f0 + epsilon;
    x -= delta = (-1 * epsilon * (f0 - y)) / (f0 - f1);
  } while (steps-- > 0 && Math.abs(delta) > epsilon);
  return steps < 0 ? Number.NaN : x;
}

function solver(f: (x: number) => number): (x: number) => number {
  if (f === identity || f === negate) return f;
  if (f === Math.sqrt) return square;
  if (f === Math.log) return Math.exp;
  if (f === Math.exp) return Math.log;
  return (x) => solve(f, x, x);
}

const checkValidity = (input: HTMLInputElement) => input.checkValidity();

export function number(
  extent?: [number?, number?] | RangeOptions,
  options?: RangeOptions,
): HTMLFormElement & { value: number | undefined } {
  if (options === undefined && !Array.isArray(extent))
    return createRange([undefined, undefined], false, extent);
  return createRange((extent as [number?, number?]) ?? [], false, options);
}

export function range(extent: [number?, number?] = [0, 1], options?: RangeOptions) {
  return createRange(extent, true, options);
}

function createRange(
  [lo, hi]: [number?, number?],
  slider: boolean,
  {
    format = formatTrim,
    transform,
    invert,
    label = "",
    value: initial,
    step,
    disabled,
    placeholder,
    validate = checkValidity,
    width,
  }: RangeOptions = {},
) {
  let value: number | undefined;
  if (typeof format !== "function") throw new TypeError("format is not a function");
  let min = lo == null || Number.isNaN(+lo) ? -Infinity : +lo;
  let max = hi == null || Number.isNaN(+hi) ? Infinity : +hi;
  if (min > max) {
    [min, max] = [max, min];
    if (transform === undefined) transform = negate;
  }
  if (step !== undefined) step = +step;
  const field = h("input", {
    type: "number",
    class: "sw-input-control sw-input-field sw-input-number",
    name: "number",
    min: Number.isFinite(min) ? min : undefined,
    max: Number.isFinite(max) ? max : undefined,
    step: step === undefined ? "any" : step,
    required: true,
    placeholder,
    disabled,
  });
  const f = form(slider ? "range" : "number") as HTMLFormElement & { value: number | undefined };
  const w = length(width);
  if (w) f.style.setProperty("--sw-input-width", w);
  const l = maybeLabel(label, field);

  let bar: HTMLInputElement | undefined;
  let plain: HTMLInputElement | undefined; // the untransformed range, to round to valid values
  let t: (x: number) => number = identity;
  if (slider) {
    t = transform ?? identity;
    if (typeof t !== "function") throw new TypeError("transform is not a function");
    invert ??= (t as Transform).invert ?? solver(t);
    if (typeof invert !== "function") throw new TypeError("invert is not a function");
    let tmin = +t(min);
    let tmax = +t(max);
    if (tmin > tmax) [tmin, tmax] = [tmax, tmin];
    bar = h("input", {
      type: "range",
      class: "sw-input-control sw-input-slider",
      name: "range",
      min: Number.isFinite(tmin) ? tmin : undefined,
      max: Number.isFinite(tmax) ? tmax : undefined,
      step: step === undefined || (t !== identity && t !== negate) ? "any" : step,
      disabled,
      "aria-labelledby": l?.id,
    });
    plain =
      t === identity
        ? bar
        : h("input", { type: "range", min, max, step: step === undefined ? "any" : step });
  } else invert = identity;
  const inv = invert as (x: number) => number;

  // The slider's filled part, as shadcn's Slider shows it.
  const fill = () => {
    if (!bar) return;
    const a = +bar.min;
    const b = +bar.max;
    const at = b > a ? ((bar.valueAsNumber - a) / (b - a)) * 100 : 0;
    bar.style.setProperty("--sw-input-fill", `${Math.max(0, Math.min(100, at))}%`);
  };
  const coerce = (v: number) => {
    if (!plain) return +v;
    v = Math.max(min, Math.min(max, v));
    if (!Number.isFinite(v)) return v;
    plain.valueAsNumber = v;
    return plain.valueAsNumber;
  };
  bar?.addEventListener("input", (event) => {
    const v = coerce(inv((bar as HTMLInputElement).valueAsNumber));
    fill();
    if (Number.isFinite(v)) {
      field.valueAsNumber = Math.max(min, Math.min(max, v));
      if (validate(field)) {
        value = field.valueAsNumber;
        field.value = format(value);
        return;
      }
    }
    event.stopPropagation();
  });
  field.addEventListener("input", (event) => {
    const v = coerce(field.valueAsNumber);
    if (Number.isFinite(v)) {
      if (bar) {
        bar.valueAsNumber = t(v);
        fill();
      }
      if (validate(field)) {
        value = v;
        return;
      }
    }
    event.stopPropagation();
  });

  if (l) f.append(l);
  f.append(h("div", { class: "sw-input-range" }, field, bar));
  Object.defineProperty(f, "value", {
    get: () => value,
    set(v: number) {
      v = coerce(v);
      if (Number.isFinite(v)) {
        field.valueAsNumber = v;
        if (bar) {
          bar.valueAsNumber = t(v);
          fill();
        }
        if (validate(field)) {
          value = v;
          field.value = format(value);
        }
      }
    },
  });
  if (initial === undefined && plain) initial = plain.valueAsNumber; // the middle
  if (initial !== undefined) f.value = initial;
  fill();
  return f;
}
