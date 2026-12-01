// Builds a project with the kit's Node CLI (`site-generator build`, which runs the static checks
// first), as a project's CI or the central build does. The generator is a sibling workspace
// package, run by path: site-checks does not depend on it (the generator depends on site-checks).
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "../../site-generator/src/hosts/cli.ts");
const cacheDir = join(here, "../node_modules/.cache/site-generator-packages");

/** Writes `files` as a project, builds it and returns the built site's folder. */
export async function buildProject(files: Record<string, string>): Promise<string> {
  const work = mkdtempSync(join(tmpdir(), "site-checks-build-"));
  const project = join(work, "project");
  const out = join(work, "dist");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), text);
  }
  await promisify(execFile)(
    process.execPath,
    [
      "--experimental-strip-types",
      "--no-warnings",
      cli,
      "build",
      project,
      "--out",
      out,
      "--cache",
      cacheDir,
    ],
    { cwd: dirname(cli) },
  );
  return out;
}
