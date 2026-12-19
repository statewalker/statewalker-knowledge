// Inputs.button, after Observable Inputs' (ISC licence, Copyright 2021 Observable, Inc.): one
// button counting its clicks, or several, each reducing the value its own way.
import { type Content, dispatchInput, form, h, length, maybeLabel } from "./dom.ts";

type Reduce = (value: unknown) => unknown;

export interface ButtonOptions {
  label?: Content;
  value?: unknown;
  reduce?: Reduce;
  disabled?: boolean | Iterable<Content>;
  required?: boolean;
  width?: number | string;
}

export function button(
  content: Content | Iterable<[Content, Reduce?]> = "≡",
  { label = "", value, reduce, disabled, required = false, width }: ButtonOptions = {},
) {
  const solitary = typeof content === "string" || content instanceof Node;
  let buttons: [Content, Reduce][];
  let off: Set<Content>;
  if (solitary) {
    if (!required && value === undefined) value = 0;
    if (reduce === undefined) reduce = (v = 0) => (v as number) + 1;
    off = new Set(disabled ? [content] : []);
    buttons = [[content, reduce]];
  } else {
    if (!required && value === undefined) value = null;
    const list = Array.from(content);
    off = new Set(
      disabled === true ? list.map(([c]) => c) : disabled ? (disabled as Iterable<Content>) : [],
    );
    buttons = list.map(([c, r = (v: unknown) => v]) => [c, r]);
  }
  const f = form("button") as HTMLFormElement & { value: unknown };
  const elements = buttons.map(([c, r]) => {
    if (typeof r !== "function") throw new TypeError("reduce is not a function");
    const b = h("button", { type: "button", class: "sw-input-control", disabled: off.has(c) }, c);
    const w = length(width);
    if (w) b.style.width = w;
    b.addEventListener("click", () => {
      f.value = r(f.value);
      dispatchInput(f);
    });
    return b;
  });
  const l = maybeLabel(label, solitary ? elements[0] : undefined);
  if (l) f.append(l);
  const group = solitary ? f : h("div", { class: "sw-input-buttons", role: "group" });
  if (!solitary) {
    if (l) group.setAttribute("aria-labelledby", l.id);
    f.append(group);
  }
  group.append(...elements);
  // A form has no `value` of its own: the cells read and set this one.
  let current = value;
  Object.defineProperty(f, "value", {
    get: () => current,
    set: (v) => {
      current = v;
    },
  });
  return f;
}
