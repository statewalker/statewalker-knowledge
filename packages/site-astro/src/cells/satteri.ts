// The cells as a Sätteri mdast plugin (Astro 7's default Markdown processor).
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { MdastPluginEntry } from "satteri";
import { isCellFence, PageCells } from "./compile.ts";
import { splitExpressions } from "./scan.ts";

export interface CellsOptions {
  /** The site folder: modules are named after a page's path in it. */
  siteDir: string;
  /** Where the pages' modules are written. */
  cellsDir: string;
  /** The browser runtime the modules import. */
  clientPath: string;
  /** Shown cells keep their code in their placeholders (see `PageCells`). */
  sources?: boolean;
  /** The repository: a fence's `src="<path>"` names a file in it. */
  repoRoot?: string;
}

const SRC = /(?:^|\s)src="([^"]*)"/;

/**
 * A static fence with `src="<path in the repository>"` shows that file, so the code a page shows
 * is the code that exists; the path becomes its title. A missing file, or one outside the
 * repository, fails the build, naming the page.
 */
export function sourceFence(
  meta: string,
  repoRoot: string,
  page: string,
): { meta: string; value: string } | undefined {
  const src = SRC.exec(meta)?.[1];
  if (src === undefined) return undefined;
  const outside = (path: string) => {
    const inside = relative(repoRoot, path);
    return inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside);
  };
  const file = resolve(repoRoot, src);
  if (!src || outside(file))
    throw new Error(`${page}: src="${src}" names a file outside the repository`);
  if (!existsSync(file)) throw new Error(`${page}: src="${src}": no such file in the repository`);
  // A link inside the repository may lead out of it.
  if (outside(realpathSync(file)))
    throw new Error(`${page}: src="${src}" names a file outside the repository (through a link)`);
  const rest = meta.replace(SRC, "").trim();
  return {
    meta: /(?:^|\s)title=/.test(rest) ? rest : `${rest} title="${src}"`.trim(),
    value: readFileSync(file, "utf8").replace(/\n$/, ""),
  };
}

/** A page's name: its Markdown file's path in the site (`content/guides/start.md`). */
export function pageName(siteDir: string, mdPath: string | undefined): string {
  if (!mdPath) return "page.md";
  return relative(siteDir, mdPath)
    .split(/[\\/]/)
    .map((p) => (p === ".." ? "_up" : p))
    .join("/");
}

/** Writes a file only when its content changed (Vite's watcher reloads on writes). */
function writeIfChanged(file: string, content: string) {
  if (existsSync(file) && readFileSync(file, "utf8") === content) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

export function satteriCells({
  siteDir,
  cellsDir,
  clientPath,
  sources,
  repoRoot,
}: CellsOptions): MdastPluginEntry {
  return (ctx) => {
    const mdPath = ctx.fileURL ? fileURLToPath(ctx.fileURL) : undefined;
    const page = new PageCells(mdPath, { sources });
    const name = pageName(siteDir, mdPath);
    return {
      name: "@statewalker/site-astro/cells",
      options: { position: true },
      code(node, c) {
        if (node.meta && SRC.test(node.meta) && isCellFence(node))
          throw new Error(
            `${mdPath ?? name}: a cell cannot take src="…": show the file in a static fence, or import it in the cell`,
          );
        const shown =
          repoRoot && node.meta ? sourceFence(node.meta, repoRoot, mdPath ?? name) : undefined;
        if (shown) {
          c.replaceNode(node, {
            type: "code",
            lang: node.lang,
            meta: shown.meta || null,
            value: shown.value,
          } as never);
          return;
        }
        const plan = page.add({
          lang: node.lang,
          meta: node.meta,
          value: node.value,
          line: node.position?.start.line,
        });
        if (!plan) return;
        const out = { type: "html", value: plan.html } as const;
        const echoed = {
          type: "code",
          lang: node.lang,
          meta: plan.staticMeta || null,
          value: node.value,
        } as const;
        c.replaceNode(node, (plan.echo ? [echoed, out] : [out]) as never);
      },
      text(node, c) {
        const parts = splitExpressions(node.value);
        if (!parts) return;
        const start = node.position?.start.line ?? 0;
        c.replaceNode(
          node,
          parts.map((p) => {
            if ("text" in p) return { type: "text", value: p.text };
            const line = start + (node.value.slice(0, p.offset).match(/\n/g)?.length ?? 0);
            return { type: "html", value: page.addInline(p.expr, line) };
          }) as never,
        );
      },
      after(tree, c) {
        if (!page.size) return;
        const { code, map } = page.module(clientPath, name, ctx.source);
        const file = join(cellsDir, `${name}.js`);
        writeIfChanged(file, code);
        writeIfChanged(`${file}.map`, JSON.stringify(map));
        const last = tree.children[tree.children.length - 1];
        const marker = `<sw-cells data-module="${name}" hidden></sw-cells>`;
        if (last) c.insertAfter(last as never, { type: "html", value: marker } as never);
      },
    };
  };
}
