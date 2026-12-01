/**
 * The Node CLI empties its output folder before a build. A slip in `--out` (`.`, `..`, `site`)
 * would then erase the project, so the CLI refuses any folder that holds the project or the
 * current directory, and any folder inside the project's `site/` or `.git/`.
 *
 * Paths are absolute and already resolved. Returns why the folder is refused, or undefined.
 */
import { isAbsolute, join, relative } from "node:path";

/** True when `inner` is `outer` itself or lies below it. */
function isWithin(inner: string, outer: string): boolean {
  const rel = relative(outer, inner);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function outDirRefusal(outDir: string, projectDir: string, cwd: string): string | undefined {
  if (isWithin(projectDir, outDir)) {
    return `--out ${outDir} holds the project ${projectDir}; emptying it would delete the project`;
  }
  if (isWithin(cwd, outDir)) {
    return `--out ${outDir} holds the current directory ${cwd}; emptying it would delete it`;
  }
  for (const kept of ["site", ".git"]) {
    const dir = join(projectDir, kept);
    if (isWithin(outDir, dir)) {
      return `--out ${outDir} is inside the project's ${kept}/ folder; emptying it would delete sources`;
    }
  }
  return undefined;
}
