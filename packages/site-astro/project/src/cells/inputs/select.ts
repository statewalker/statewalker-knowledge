// Inputs.select, after Observable Inputs' (ISC licence, Copyright 2021 Observable, Inc.): a native
// select (a list box when `multiple`), drawn as shadcn/ui's Select trigger.
import { createChooser } from "./chooser.ts";
import { form, h, length, maybeLabel, stringify } from "./dom.ts";

export const select = createChooser(
  undefined,
  false,
  ({ data, index, selected, disabled, all, format, multiple, size, options }) => {
    const control = h("select", {
      class: "sw-input-control sw-input-field",
      name: "input",
      disabled: all,
      multiple,
      size,
    });
    for (const i of index)
      control.append(
        h(
          "option",
          { value: i, disabled: disabled(i), selected: selected(i) },
          stringify(format(data[i], i, data)),
        ),
      );
    // `selected` attributes set the options' initial state; a single select picks the first
    // option when none is selected, as Observable's does.
    const f = form(multiple ? "select-multiple" : "select");
    const w = length(options.width);
    if (w) f.style.setProperty("--sw-input-width", w);
    const l = maybeLabel(options.label, control);
    if (l) f.append(l);
    f.append(control);
    return { form: f, controls: Array.from(control.options) };
  },
);
