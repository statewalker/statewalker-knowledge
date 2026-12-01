// Node only: TypeDoc for a project read through a FilesApi with no folder on disk (a git site,
// read from a bare clone's commit). TypeDoc reads the package, its tsconfig and what that
// extends from disk, so the repository's files (no `node_modules`, no `.git`) are written into a
// temporary folder on first use, TypeDoc runs there, and `dispose()` removes the folder. Nothing
// is written into the clone; error messages name the package as the repository does, never the
// temporary folder.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { FilesApi } from "@statewalker/webrun-files";
import type { TypedocRunner } from "../core/api.ts";

/** Folders never written out: installs and git data. */
const SKIPPED_DIRS = new Set(["node_modules", ".git"]);

/** The link reading a commit's tree gives (`lstat` and `readlink`, when the FilesApi has them). */
interface LinkReader {
  lstat?(path: string): Promise<{ kind: string } | undefined>;
  readlink?(path: string): Promise<string | Uint8Array | undefined>;
}

/** Whether `inner` is `outer` or below it. */
function isWithin(inner: string, outer: string): boolean {
  const rel = relative(outer, inner);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * Writes the tree under `dir` into `target`. A symbolic link is recreated as a link when its
 * target is relative and stays inside the repository (a local checkout follows it too); any other
 * link is left out, so nothing written can lead out of the temporary folder.
 */
async function writeTree(files: FilesApi, dir: string, target: string): Promise<void> {
  const links = files as FilesApi & LinkReader;
  for await (const info of files.list(dir)) {
    if (info.kind === "directory") {
      if (!SKIPPED_DIRS.has(info.name)) await writeTree(files, info.path, target);
      continue;
    }
    const file = join(target, info.path);
    mkdirSync(dirname(file), { recursive: true });
    if ((await links.lstat?.(info.path))?.kind === "symlink") {
      const read = await links.readlink?.(info.path);
      const to = typeof read === "string" ? read : read && new TextDecoder().decode(read);
      if (to && !isAbsolute(to) && isWithin(resolve(dirname(file), to), target))
        symlinkSync(to, file);
      continue;
    }
    const chunks: Uint8Array[] = [];
    for await (const chunk of files.read(info.path)) chunks.push(chunk);
    writeFileSync(file, Buffer.concat(chunks));
  }
}

export interface CheckoutTypedoc {
  typedoc: TypedocRunner;
  /** Removes the temporary folder (if one was written). */
  dispose(): void;
}

/**
 * A TypeDoc runner over `repository` (the whole repository) whose project is its folder `path`:
 * package folders are relative to that project, as in a local build.
 */
export function checkoutTypedoc(o: {
  repository: FilesApi;
  path: string;
  run: (packageDir: string) => Promise<unknown>;
}): CheckoutTypedoc {
  let root: string | undefined;
  let written: Promise<void> | undefined;
  const typedoc: TypedocRunner = async (dir) => {
    if (!root) {
      root = mkdtempSync(join(tmpdir(), "site-generator-typedoc-"));
      written = writeTree(o.repository, "/", root);
    }
    await written;
    const project = resolve(root, o.path);
    const packageDir = resolve(project, dir);
    const inside = relative(root, packageDir);
    if (inside === ".." || inside.startsWith(`..${sep}`))
      throw new Error(`${dir} is outside the repository`);
    try {
      return await o.run(packageDir);
    } catch (error) {
      const message = (error as Error).message.split(`${project}${sep}`).join("");
      throw new Error(message.split(root).join("<repository>"));
    }
  };
  return {
    typedoc,
    dispose() {
      if (root) rmSync(root, { recursive: true, force: true });
    },
  };
}
