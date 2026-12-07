// Vite side: `virtual:sw-cells` maps each generated page module to a lazy import, and
// notebook-kit's CDN imports (https://esm.sh/<pkg>) are served from the site's
// node_modules when the package is installed there (one React, offline builds);
// otherwise they stay CDN URLs.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

const VIRTUAL = "virtual:sw-cells";
const RESOLVED = "\0" + VIRTUAL;

function esmShPackage(url: string) {
  const path = url.slice("https://esm.sh/".length).split("?")[0];
  const parts = path.split("/");
  const n = parts[0].startsWith("@") ? 2 : 1;
  const name = parts
    .slice(0, n)
    .join("/")
    .replace(/(.)@[^/]*$/, "$1");
  return [name, ...parts.slice(n)].join("/");
}

export function cellsVitePlugin({
  cellsDir,
  siteDir,
}: {
  cellsDir: string;
  siteDir: string;
}): Plugin {
  return {
    name: "statewalker:observable-cells",
    enforce: "pre",
    async resolveId(id, importer) {
      if (id === VIRTUAL) return RESOLVED;
    },
    // Rewrites esm.sh URLs in notebook-kit's modules (JS imports, CSS @import) to installed
    // packages. A transform, not resolveId: Vite's dev server never resolves https:// imports.
    async transform(code, id) {
      if (!id.includes("notebook-kit") || !code.includes("https://esm.sh/")) return;
      const local = async (url: string) => {
        const spec = esmShPackage(url);
        const r =
          (await this.resolve(spec, join(siteDir, "package.json"), { skipSelf: true })) ??
          (await this.resolve(spec, join(import.meta.dirname, "package.json"), { skipSelf: true }));
        return r ? { spec, id: r.id } : undefined;
      };
      let out = code;
      const isCss = id.split("?")[0].endsWith(".css");
      const pattern = isCss
        ? /@import url\("(https:\/\/esm\.sh\/[^"]+\.css)"\);?/g
        : /(["'`])(https:\/\/esm\.sh\/[^"'`]+)\1/g;
      for (const m of code.matchAll(pattern)) {
        const url = isCss ? m[1] : m[2];
        if (!isCss && /\.(css|wasm)$|\$\{/.test(url)) continue; // assets and templates stay on the CDN
        const r = await local(url);
        if (!r) continue;
        out = out.replace(
          m[0],
          isCss ? `@import url(${JSON.stringify(r.id)});` : JSON.stringify(r.spec),
        );
      }
      return out === code ? undefined : { code: out, map: null };
    },
    load(id) {
      if (id !== RESOLVED) return;
      const files = existsSync(cellsDir)
        ? readdirSync(cellsDir).filter((f) => f.endsWith(".js"))
        : [];
      return `export default {\n${files.map((f) => `  ${JSON.stringify(f.slice(0, -3))}: () => import(${JSON.stringify(join(cellsDir, f))}),`).join("\n")}\n};\n`;
    },
    configureServer(server) {
      server.watcher.add(cellsDir);
      const refresh = (file: string) => {
        if (!file.startsWith(cellsDir)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", refresh);
    },
  };
}
