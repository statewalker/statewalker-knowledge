// Vite side of the cells:
// - `virtual:sw-cells` maps each page's module to a lazy import;
// - a page's module is loaded with its source map (back to the Markdown);
// - bare imports a cell makes resolve from the site first, then from the kit (its React, d3...);
// - notebook-kit's CDN imports (https://esm.sh/<pkg>) become the installed packages, so a site
//   runs offline from its own bundle with one React.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

const VIRTUAL = "virtual:sw-cells";
const RESOLVED = `\0${VIRTUAL}`;

/** `https://esm.sh/d3@7/dist/x?bundle` → `d3/dist/x`. */
export function esmShPackage(url: string): string {
  const path = url.slice("https://esm.sh/".length).split("?")[0] ?? "";
  const parts = path.split("/");
  const n = parts[0]?.startsWith("@") ? 2 : 1;
  const name = parts
    .slice(0, n)
    .join("/")
    .replace(/(.)@[^/]*$/, "$1");
  return [name, ...parts.slice(n)].join("/");
}

const HTL_PREFIX = "data-htl-";

/**
 * htl (Observable's Hypertext Literal, under Observable Inputs) writes a function-valued attribute
 * such as `onclick=${fn}` as `onclick=::0` into a template, then sets the function as the
 * element's property. The placeholder is an inline handler, which the site's policy refuses
 * (`script-src-attr`) before htl removes it. This writes the placeholder under another name
 * (`data-htl-onclick=::0`) and sets the same property from it. `undefined` when htl's source is
 * not the one this was written for.
 */
export function htlWithoutInlineHandlers(code: string): string | undefined {
  const placeholder = `              if ((name === "style" && isObjectLiteral(value)) || typeof value === "function") {
                string += "::" + j;`;
  const property = `              if (typeof value === "function") {
                node[name] = value;`;
  if (!code.includes(placeholder) || !code.includes(property)) return undefined;
  return code
    .replace(
      placeholder,
      `              if ((name === "style" && isObjectLiteral(value)) || typeof value === "function") {
                if (typeof value === "function") string = string.slice(0, attributeNameStart - strings[j - 1].length) + "${HTL_PREFIX}" + name + "=";
                string += "::" + j;`,
    )
    .replace(
      property,
      `              if (typeof value === "function") {
                node[name.startsWith("${HTL_PREFIX}") ? name.slice(${HTL_PREFIX.length}) : name] = value;`,
    );
}
const isBare = (id: string) =>
  !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("\0") && !/^[a-z]+:/i.test(id);

export function cellsVitePlugin(options: {
  cellsDir: string;
  siteDir: string;
  kitDir: string;
}): Plugin {
  const { cellsDir, siteDir, kitDir } = options;
  const inCells = (id?: string) => !!id && id.split("?")[0]?.startsWith(cellsDir);
  const fromKit = join(kitDir, "package.json");
  return {
    name: "@statewalker/site-astro/cells",
    enforce: "pre",
    async resolveId(id, importer) {
      if (id === VIRTUAL) return RESOLVED;
      // A page's module lives in the site's cache: a package the site does not install is the kit's.
      if (isBare(id) && inCells(importer)) {
        const own = await this.resolve(id, importer, { skipSelf: true });
        return own ?? (await this.resolve(id, fromKit, { skipSelf: true }));
      }
      // notebook-kit's CDN imports, made bare by `transform` below, may name a package only the
      // site installs (its stdlib's jszip): what notebook-kit's folder cannot reach comes from the
      // site (statewalker/statewalker-knowledge#81). Bare, not the file, for Vite's dep optimizer.
      if (isBare(id) && importer?.includes("notebook-kit")) {
        const kit = await this.resolve(id, importer, { skipSelf: true });
        return kit ?? (await this.resolve(id, join(siteDir, "package.json"), { skipSelf: true }));
      }
    },
    load(id) {
      if (id === RESOLVED) {
        const files = existsSync(cellsDir)
          ? (readdirSync(cellsDir, { recursive: true }) as string[])
              .map((f) => f.split("\\").join("/"))
              .filter((f) => f.endsWith(".md.js") || f.endsWith(".mdx.js"))
          : [];
        return `export default {\n${files
          .map(
            (f) =>
              `  ${JSON.stringify(f.slice(0, -3))}: () => import(${JSON.stringify(join(cellsDir, f))}),`,
          )
          .join("\n")}\n};\n`;
      }
      const file = id.split("?")[0] ?? "";
      if (inCells(file) && file.endsWith(".js") && existsSync(file)) {
        const map = `${file}.map`;
        return {
          code: readFileSync(file, "utf8"),
          map: existsSync(map) ? readFileSync(map, "utf8") : null,
        };
      }
    },
    // A transform, not resolveId: Vite's dev server never resolves https:// imports.
    async transform(code, id) {
      if (/[\\/]htl[\\/]src[\\/]index\.js$/.test(id.split("?")[0] ?? "")) {
        const out = htlWithoutInlineHandlers(code);
        if (!out)
          this.warn(`${id}: not the htl this kit knows: its inline handlers break the site's CSP`);
        return out ? { code: out, map: null } : undefined;
      }
      if (!id.includes("notebook-kit") || !code.includes("https://esm.sh/")) return;
      const local = async (url: string) => {
        const spec = esmShPackage(url);
        const r =
          (await this.resolve(spec, join(siteDir, "package.json"), { skipSelf: true })) ??
          (await this.resolve(spec, fromKit, { skipSelf: true }));
        return r ? { spec, id: r.id } : undefined;
      };
      let out = code;
      const isCss = id.split("?")[0]?.endsWith(".css");
      const pattern = isCss
        ? /@import url\("(https:\/\/esm\.sh\/[^"]+\.css)"\);?/g
        : /(["'`])(https:\/\/esm\.sh\/[^"'`]+)\1/g;
      for (const m of code.matchAll(pattern)) {
        const url = (isCss ? m[1] : m[2]) ?? "";
        if (!isCss && /\.(css|wasm)$|\$\{/.test(url)) continue; // assets and templates stay as they are
        const r = await local(url);
        if (!r) continue;
        out = out.replace(
          m[0],
          isCss ? `@import url(${JSON.stringify(r.id)});` : JSON.stringify(r.spec),
        );
      }
      return out === code ? undefined : { code: out, map: null };
    },
    configureServer(server) {
      server.watcher.add(cellsDir);
      server.watcher.on("add", (file) => {
        if (!file.startsWith(cellsDir)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: "full-reload" });
      });
    },
  };
}
