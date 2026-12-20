// Inputs.radio, Inputs.checkbox and Inputs.toggle, after Observable Inputs' (ISC licence,
// Copyright 2021 Observable, Inc.): native radios and checkboxes, so keyboard and screen readers
// work as on any form, styled by the kit's tokens.
import { createChooser } from "./chooser.ts";
import { type Content, form, h, maybeLabel } from "./dom.ts";

function createCheckbox(multiple: boolean, type: "radio" | "checkbox") {
  return createChooser(
    multiple,
    true,
    ({ data, index, selected, disabled, all, format, options }) => {
      const f = form(type);
      const l = maybeLabel(options.label);
      const group = h("div", {
        class: "sw-input-options",
        role: type === "radio" ? "radiogroup" : "group",
        "aria-labelledby": l?.id,
      });
      const controls = index.map((i) => {
        const input = h("input", {
          type,
          class: "sw-input-control",
          name: "input",
          value: i,
          checked: selected(i),
          disabled: all || disabled(i),
        });
        group.append(h("label", { class: "sw-input-option" }, input, format(data[i], i, data)));
        return input;
      });
      if (l) f.append(l);
      f.append(group);
      return { form: f, controls };
    },
  );
}

export const radio = createCheckbox(false, "radio");
export const checkbox = createCheckbox(true, "checkbox");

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
