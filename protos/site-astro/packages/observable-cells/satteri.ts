// The cells as a Sätteri mdast plugin (Astro 7's default Markdown processor).
import { fileURLToPath } from "node:url";
import type { MdastPluginEntry } from "satteri";
import { PageCells } from "./compile.ts";

export function satteriCells({
  cellsDir,
  root,
}: {
  cellsDir: string;
  root: string;
}): MdastPluginEntry {
  return (ctx) => {
    const page = new PageCells(ctx.fileURL ? fileURLToPath(ctx.fileURL) : undefined);
    return {
      name: "statewalker-observable-cells",
      code(node, c) {
        const plan = page.add(node);
        if (!plan) return;
        const out = { type: "html", value: plan.html } as const;
        const nodes = plan.echo
          ? [
              {
                type: "code",
                lang: node.lang,
                meta: plan.staticMeta || null,
                value: node.value,
              } as const,
              out,
            ]
          : [out];
        c.replaceNode(node, nodes as never);
      },
      text(node, c) {
        const parts = page.splitInline(node.value);
        if (!parts) return;
        c.replaceNode(
          node,
          parts.map((p) =>
            "html" in p ? { type: "html", value: p.html } : { type: "text", value: p.text },
          ) as never,
        );
      },
      after(tree, c) {
        const marker = page.write(cellsDir, root);
        const last = tree.children[tree.children.length - 1];
        if (marker && last) c.insertAfter(last as never, { type: "html", value: marker } as never);
      },
    };
  };
}
