// Loaded on every Markdown page; runs the cells module the page names, if any.
import modules from "virtual:sw-cells";
import "@observablehq/notebook-kit/inspector.css";

for (const el of document.querySelectorAll<HTMLElement>("sw-cells[data-module]")) {
  const load = (modules as Record<string, () => Promise<{ default(root: ParentNode): unknown }>>)[
    el.dataset.module!
  ];
  if (!load) {
    console.error(
      `observable-cells: no module ${el.dataset.module} (stale cache? delete .astro and rebuild)`,
    );
    continue;
  }
  load().then((m) => m.default(el.parentElement ?? document));
}
