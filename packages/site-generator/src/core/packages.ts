// npm packages for the bundler: fetched from the registry (webrun-modules), cached in a FilesApi
// package store, pinned to the generator's versions so a page gets one React, one runtime.
//
// Which version a package name gets: its pin, whatever asks for it (one copy per page); else the
// range of an `npm:<name>@<range>` specifier; else the range the importer's `package.json`
// declares; else the latest. An `npm:` range a pin does not satisfy (a dist-tag satisfies none)
// still gets the pin, and is recorded in `conflicts` for the build to report.
import type { Importer, Mount, PackageStore } from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { npmRegistrySource } from "@statewalker/webrun-modules";
import satisfies from "semver/functions/satisfies.js";
import { cspSafe } from "./csp-safe.ts";
import { copyTree, tryReadText, writeText } from "./fs.ts";

type Manifest = NonNullable<Mount["manifest"]>;
const FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"] as const;

export interface PackageStoreOptions {
  /** Where downloaded packages are kept between builds (a folder, OPFS, memory). */
  cache: FilesApi;
  /** Versions the generator pins: every importer gets these. */
  pins: Record<string, string>;
  fetch?: typeof fetch;
  /** Counts what came from the cache and what from the registry. */
  stats?: { cached: number; fetched: number };
}

/** An `npm:<name>@<range>` import of a pinned package whose pin does not satisfy the range. */
export interface PinConflict {
  name: string;
  range: string;
  pinned: string;
  /** The importing file, as the bundler names it (`/entries/page-3.js` for a page's cells). */
  importer: string;
}

export function pinnedPackages(opts: PackageStoreOptions): PackageStore & {
  load(name: string, range?: string): Promise<Mount>;
  /** The conflicts met so far (see {@link PinConflict}). */
  conflicts: PinConflict[];
} {
  const conflicts: PinConflict[] = [];
  const registry = npmRegistrySource(opts.fetch ? { fetch: opts.fetch } : {});
  const byKey = new Map<string, Promise<Mount>>();
  const byVersion = new Map<string, Mount>();

  async function fromCache(name: string, range: string): Promise<Mount | undefined> {
    const dir = `/${encodeURIComponent(`${name}@${range}`)}`;
    const meta = await tryReadText(opts.cache, `${dir}/.meta.json`);
    if (!meta) return undefined;
    const { version } = JSON.parse(meta) as { version: string };
    const files = new CompositeFilesApi(opts.cache, dir);
    const manifest = JSON.parse((await tryReadText(files, "/package.json")) ?? "{}") as Manifest;
    if (opts.stats) opts.stats.cached++;
    return { prefix: `npm:${name}@${version}`, files, root: "/", manifest };
  }

  async function load(name: string, range = "latest"): Promise<Mount> {
    const key = `${name}@${range}`;
    let p = byKey.get(key);
    if (!p) {
      p = (async () => {
        let m = await fromCache(name, range);
        if (!m) {
          const pkg = await registry.load({
            pkg: name,
            version: range === "latest" ? undefined : range,
          });
          const dir = `/${encodeURIComponent(key)}`;
          await copyTree(pkg.files, "/", opts.cache, dir);
          await writeText(
            opts.cache,
            `${dir}/.meta.json`,
            JSON.stringify({ version: pkg.version }),
          );
          if (opts.stats) opts.stats.fetched++;
          m = {
            prefix: `npm:${pkg.name}@${pkg.version}`,
            files: new CompositeFilesApi(opts.cache, dir),
            root: "/",
            manifest: pkg.manifest as Manifest,
          };
        }
        const seen = byVersion.get(m.prefix);
        if (seen) return seen; // two ranges, one version: one copy
        m = await cspSafe(m);
        byVersion.set(m.prefix, m);
        return m;
      })();
      byKey.set(key, p);
    }
    return p;
  }

  return {
    load,
    conflicts,
    async get(name: string, importer: Importer, explicit?: string) {
      const pinned = opts.pins[name];
      if (pinned) {
        if (explicit && !satisfies(pinned, explicit)) {
          const importerPath = importer.path;
          if (
            !conflicts.some(
              (c) => c.importer === importerPath && c.name === name && c.range === explicit,
            )
          )
            conflicts.push({ name, range: explicit, pinned, importer: importerPath });
        }
        return load(name, pinned);
      }
      let range = explicit;
      if (!range) {
        for (const f of FIELDS) {
          const r = importer.mount.manifest?.[f]?.[name];
          if (r) {
            range = r;
            break;
          }
        }
      }
      return load(name, range ?? "latest");
    },
  };
}
