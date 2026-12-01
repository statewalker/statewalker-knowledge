// Builds a project with the kit's generator (`@statewalker/site-generator`'s `generate()`) into a
// folder, as `site-generator build` does.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generate } from "@statewalker/site-generator";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import * as esbuild from "esbuild-wasm";

const here = dirname(fileURLToPath(import.meta.url));
// The theme the generator depends on, resolved from the generator's own folder.
const require = createRequire(
  createRequire(import.meta.url).resolve("@statewalker/site-generator/package.json"),
);
const themeDir = dirname(require.resolve("@statewalker/site-theme/package.json"));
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
  mkdirSync(out, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });
  const { problems } = await generate({
    source: new NodeFilesApi({ rootDir: project }),
    out: new NodeFilesApi({ rootDir: out }),
    theme: new NodeFilesApi({ rootDir: themeDir }),
    cache: new NodeFilesApi({ rootDir: cacheDir }),
    esbuild,
  });
  if (problems.length) throw new Error(`build problems: ${JSON.stringify(problems)}`);
  return out;
}
