// Tables on phones (statewalker/statewalker-root#600): a wide Markdown table squeezes its last
// columns to a sliver at 390 px. This Sätteri hast plugin gives every body cell its column's
// header as `data-label`; the design's CSS stacks each row on narrow screens and shows the label
// before each cell, so the table reads as one labelled block per row; on wide screens such a
// table fits the column and its header row sticks. Otherwise (tablets, tables without header text)
// a table is Starlight's box that scrolls sideways: `tabindex="0"` lets a keyboard reach and scroll
// it (WCAG 2.1.1, axe's scrollable-region-focusable).
import { isSatteriProcessor } from "@astrojs/markdown-satteri";
import type { AstroIntegration } from "astro";
import type { HastPluginEntry, HastVisitorContext } from "satteri";

interface Element {
  type: "element";
  tagName: string;
  children?: readonly Node[];
}
type Node = Element | { type: string };

const elements = (nodes: readonly Node[] | undefined, tag: string) =>
  (nodes ?? []).filter((n): n is Element => n.type === "element" && (n as Element).tagName === tag);

/** Labels each body cell of a table with its column's header text. */
export function labelTableCells(table: Readonly<Element>, ctx: HastVisitorContext): void {
  const head = elements(table.children, "thead")[0];
  const headerRow = elements(head?.children, "tr")[0];
  const labels = elements(headerRow?.children, "th").map((th) =>
    ctx.textContent(th as never).trim(),
  );
  if (!labels.some(Boolean)) return;
  for (const body of elements(table.children, "tbody"))
    for (const row of elements(body.children, "tr"))
      elements(row.children, "td").forEach((td, i) => {
        if (labels[i]) ctx.setProperty(td as never, "dataLabel", labels[i]);
      });
}

/**
 * Wide screens: a labelled table fits the column (tables.css) only if its longest words do; CSS
 * cannot tell, so this page script marks one that does not (`sw-table-overflows`), and it stays a
 * box that scrolls sideways. Run at load, once fonts are in, and on resize.
 */
export const TABLE_FIT_SCRIPT = `(() => {
  const fit = () => {
    for (const t of document.querySelectorAll(".sl-markdown-content table")) {
      t.classList.remove("sw-table-overflows");
      if (t.scrollWidth > t.parentElement.clientWidth + 1) t.classList.add("sw-table-overflows");
    }
  };
  addEventListener("DOMContentLoaded", fit);
  addEventListener("resize", fit);
  document.fonts?.ready.then(fit);
})();`;

export const tableLabels: HastPluginEntry = () => ({
  name: "@statewalker/site-astro/tables",
  element: {
    filter: ["table"],
    visit: (node, ctx) => {
      ctx.setProperty(node, "tabIndex", 0);
      labelTableCells(node as unknown as Element, ctx);
    },
  },
});

export function phoneTables(): AstroIntegration {
  return {
    name: "@statewalker/site-astro/tables",
    hooks: {
      "astro:config:setup"({ config, logger }) {
        const processor = config.markdown.processor;
        if (isSatteriProcessor(processor)) processor.options.hastPlugins.push(tableLabels as never);
        else logger.warn("Markdown is not processed by Sätteri: tables keep their phone layout");
      },
    },
  };
}
