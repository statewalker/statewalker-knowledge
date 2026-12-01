// One bundler for everything the build runs or ships: the site config, data loaders, the theme's
// server renderer and the pages' scripts (bundled together, sharing chunks). All files come from
// FilesApi instances.
import {
  type BundleOptions,
  bundle,
  type Esbuild,
  type PackageStore,
} from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { importCode, writeText } from "./fs.ts";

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

/**
 * The esm.sh imports above that are CommonJS packages. notebook-kit loads them with `import()`,
 * and in a chunked bundle `import()` of CommonJS gives only `default` (`export *` from it gives
 * nothing), so their stand-ins name each export, as found by running the package once per build.
 */
const COMMONJS = ["react", "react-dom/client", "react/jsx-runtime"];

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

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

/** One output of {@link Bundler.bundleEntries}: an entry's module or a shared chunk. */
export interface BundledFile {
  /** Its name; the entries import the chunks as `./<name>`, so all are written side by side. */
  name: string;
  /** The entry's key, as given; `undefined` for a shared chunk (`chunk-<hash>.js`). */
  entry?: string;
  code: string;
}

export interface Bundler {
  bundle(
    entryPath: string,
    opts?: { platform?: "browser" | "neutral"; minify?: boolean },
  ): Promise<string>;
  /**
   * Bundles several browser entries (`key -> path`) in one run: modules two or more of them
   * import go to shared chunks, so each is shipped once for the whole site.
   */
  bundleEntries(
    entries: Record<string, string>,
    opts?: { minify?: boolean },
  ): Promise<BundledFile[]>;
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
  /** Export names of the {@link COMMONJS} packages, once they are known. */
  let exportsOf: Record<string, string[]> | undefined;
  const options = (minify: boolean, platform: "browser" | "neutral"): BundleOptions => ({
    esbuild,
    files: ws.files,
    root: "/",
    packages,
    sourcemap: false,
    minify,
    platform,
    conditions: ["browser"],
    modules: (spec: string) => {
      const esm = ESM_SH[spec];
      const names = esm ? exportsOf?.[esm] : undefined;
      if (esm && names) {
        const named = names.filter((n) => n !== "default" && IDENTIFIER.test(n));
        return `import * as m from "${esm}";\nexport default m.default;\nexport const { ${named.join(", ")} } = m;`;
      }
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
  return {
    async entry(name, source) {
      const path = `/entries/${name}`;
      await writeText(ws.files, path, source);
      return path;
    },
    async bundle(entryPath, o = {}) {
      const opts = options(o.minify ?? false, o.platform === "neutral" ? "neutral" : "browser");
      const { code } = await bundle({ ...opts, entry: entryPath });
      return code;
    },
    async bundleEntries(entries, o = {}) {
      if (!exportsOf) {
        const path = `/entries/commonjs-exports.js`;
        await writeText(
          ws.files,
          path,
          [
            ...COMMONJS.map((spec, i) => `import * as m${i} from ${JSON.stringify(spec)};`),
            `export default {${COMMONJS.map((spec, i) => `${JSON.stringify(spec)}: Object.keys(m${i})`).join(", ")}};`,
          ].join("\n"),
        );
        const { code } = await bundle({ ...options(false, "browser"), entry: path });
        exportsOf = (await importCode<{ default: Record<string, string[]> }>(code)).default;
      }
      const { files } = await bundle({
        ...options(o.minify ?? false, "browser"),
        entries,
        splitting: true,
      });
      const keyOf = new Map(Object.entries(entries).map(([key, path]) => [path, key]));
      return files.map((f) => ({
        name: f.path,
        entry: f.entry === undefined ? undefined : keyOf.get(f.entry),
        code: f.code,
      }));
    },
  };
}
