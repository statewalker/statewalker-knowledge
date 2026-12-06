// Loaded on every Markdown page: runs the cells module the page names, if any.
import modules from "virtual:sw-cells";
import "@observablehq/notebook-kit/inspector.css";

type PageModule = { default(root: ParentNode): unknown };

for (const el of document.querySelectorAll<HTMLElement>("sw-cells[data-module]")) {
  const name = el.dataset.module ?? "";
  const load = (modules as Record<string, () => Promise<PageModule>>)[name];
  if (!load) {
    console.error(
      `site-astro: no cells module for ${name} (a stale cache? delete the site's .cache)`,
    );
    continue;
  }
  load().then((m) => m.default(el.parentElement ?? document));
}
