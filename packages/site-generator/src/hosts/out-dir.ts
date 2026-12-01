/**
 * The Node CLI empties its output folder before a build. A slip in `--out` (`.`, `..`, `site`)
 * would then erase the project, so the CLI refuses any folder that holds the project or the
 * current directory, and any folder inside the project's `site/` or `.git/`.
 *
 * Paths are absolute and already resolved. Returns why the folder is refused, or undefined.
 *
 * `build-all` empties `<out>/<name>/` for each site, so it also refuses a site folder that holds
 * anything but an earlier build of this generator (`siteOutDirRefusal`): `--out .` in a folder
 * holding an unrelated `httpeers/` clone must not delete it.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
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

/** Whether `dir/build.json` is one this generator wrote (`builtAt` and `pages`). */
function hasEarlierBuild(dir: string): boolean {
  try {
    const json = JSON.parse(readFileSync(join(dir, "build.json"), "utf8")) as {
      builtAt?: unknown;
      pages?: unknown;
    };
    return typeof json.builtAt === "string" && Array.isArray(json.pages);
  } catch {
    return false;
  }
}

/**
 * Why a site's output folder may not be emptied, or undefined: it may be missing, empty, or hold
 * an earlier build (its `build.json`); anything else is someone's files.
 */
export function siteOutDirRefusal(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  if (!statSync(dir).isDirectory()) return `${dir} is not a folder; it would be deleted`;
  if (readdirSync(dir).length === 0 || hasEarlierBuild(dir)) return undefined;
  return `${dir} has no build.json from an earlier build; emptying it would delete files this generator did not write`;
}
