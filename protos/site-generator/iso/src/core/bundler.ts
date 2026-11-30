// One bundler for everything the build runs or ships: the site config, data loaders, the theme's
// server renderer and each page's cell module. All files come from FilesApi instances.
import { bundle, type Esbuild, type PackageStore } from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { writeText } from "./fs.ts";

/** notebook-kit's stdlib reaches esm.sh; the static site bundles these packages instead. */
const ESM_SH: Record<string, string> = {
  "https://esm.sh/@observablehq/inputs": "@observablehq/inputs",
  "https://esm.sh/@observablehq/plot": "@observablehq/plot",
  "https://esm.sh/htl": "htl",
  "https://esm.sh/d3-dsv": "d3-dsv",
  "https://esm.sh/react": "react",
  "https://esm.sh/react-dom/client": "react-dom/client",
  "https://esm.sh/react/jsx-runtime": "react/jsx-runtime",
};

export interface Workspace {
  /** `/project` = the site's repository, `/theme` = the theme package, `/entries` = generated. */
  files: FilesApi;
  /** Bare specifier -> workspace path (`@site` -> `/project/site`, workspace packages). */
  aliases: Record<string, string>;
}

export async function createWorkspace(opts: {
  project: FilesApi;
  theme: FilesApi;
  pins: Record<string, string>;
  aliases: Record<string, string>;
}): Promise<Workspace> {
  const root = new MemFilesApi();
  await writeText(
    root,
    "/package.json",
    JSON.stringify({ name: "site-build", dependencies: opts.pins }),
  );
  const files = new CompositeFilesApi(root)
    .mount("/project", opts.project)
    .mount("/theme", opts.theme);
  return { files, aliases: opts.aliases };
}

export interface Bundler {
  bundle(
    entryPath: string,
    opts?: { platform?: "browser" | "neutral"; minify?: boolean },
  ): Promise<string>;
  entry(name: string, source: string): Promise<string>;
}

export function createBundler(esbuild: Esbuild, ws: Workspace, packages: PackageStore): Bundler {
  const aliasOf = (spec: string): string | undefined => {
    for (const [name, target] of Object.entries(ws.aliases)) {
      if (spec === name) return target;
      if (spec.startsWith(`${name}/`)) return target + spec.slice(name.length);
    }
    return undefined;
  };
  return {
    async entry(name, source) {
      const path = `/entries/${name}`;
      await writeText(ws.files, path, source);
      return path;
    },
    async bundle(entryPath, o = {}) {
      const { code } = await bundle({
        esbuild,
        files: ws.files,
        root: "/",
        entry: entryPath,
        packages,
        sourcemap: false,
        minify: o.minify ?? false,
        platform: o.platform === "neutral" ? "neutral" : "browser",
        conditions: ["browser"],
        modules: (spec: string) => {
          const esm = ESM_SH[spec];
          if (esm) return `export * from "${esm}";`;
          // Libraries notebook-kit loads lazily from esm.sh and this site does not bundle: a stub
          // that fails only when used, so nothing is fetched off-origin.
          if (spec.startsWith("https://esm.sh/") && !/\.css$/.test(spec)) {
            return `module.exports = new Proxy({}, { get(_, k) { if (k === "__esModule" || typeof k === "symbol") return undefined; throw new Error(${JSON.stringify(`not bundled in this site: ${spec}`)}); } });`;
          }
          const target = aliasOf(spec);
          if (target) return `export * from "${target}";`;
          return undefined;
        },
        esbuildOptions: { jsx: "automatic", loader: { ".css": "empty" } },
      });
      return code;
    },
  };
}
