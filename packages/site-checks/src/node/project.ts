// The static checks of a project on disk: find the project, import its config, check its files.
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { FilesApi } from "@statewalker/webrun-files";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import {
  checkSource,
  type Problem,
  type SiteConfigLike,
  type SitePreset,
} from "../static/check-source.ts";
import { loadSiteConfig } from "./load-config.ts";

/**
 * The project folder for `dir`: `dir` itself when it holds `site/`, its parent when `dir` is the
 * `site/` folder (it holds `site.config.ts` or `pages/`).
 */
export function findProject(dir: string): string {
  const abs = resolve(dir);
  if (existsSync(join(abs, "site"))) return abs;
  if (
    basename(abs) === "site" &&
    (existsSync(join(abs, "site.config.ts")) || existsSync(join(abs, "pages")))
  )
    return dirname(abs);
  return abs;
}

export interface ProjectReport {
  project: string;
  problems: Problem[];
  pages: number;
}

export interface CheckProjectOptions {
  /**
   * The project's files, when they are more than its folder: the folder with sources mounted
   * under `/sources/<name>/` (a composite FilesApi). Default: the project folder.
   */
  files?: FilesApi;
  /**
   * Presets known by name. A preset the config names that is not here is imported from the
   * project's own dependencies.
   */
  presets?: Record<string, SitePreset>;
  /** Type checks the project's live cells (`@statewalker/notebook-typecheck`). */
  typecheck?: (input: { project: string; config: SiteConfigLike }) => Promise<Problem[]>;
}

const CONFIG = "site/site.config.ts";

/** The preset `name`: a known one, or the default export of the project's installed package. */
async function findPreset(
  project: string,
  name: string,
  known: Record<string, SitePreset>,
): Promise<SitePreset | undefined> {
  if (known[name]) return known[name];
  let path: string;
  try {
    path = createRequire(join(project, "package.json")).resolve(name);
  } catch {
    return undefined;
  }
  const mod = (await import(pathToFileURL(path).href)) as {
    default?: SitePreset;
    preset?: SitePreset;
  };
  return mod.default ?? mod.preset;
}

/** Runs the static checks on the project that holds (or is) `dir`. */
export async function checkProject(
  dir: string,
  options: CheckProjectOptions = {},
): Promise<ProjectReport> {
  const project = findProject(dir);
  const problems: Problem[] = [];
  let config: SiteConfigLike | undefined;
  try {
    config = (await loadSiteConfig(project)) as SiteConfigLike | undefined;
    if (config !== undefined && (config === null || typeof config !== "object")) {
      problems.push({
        page: "site/site.config.ts",
        message: "does not default-export defineSite({...})",
      });
      config = undefined;
    }
  } catch (e) {
    problems.push({
      page: "site/site.config.ts",
      message: `does not load: ${(e as Error).message.split("\n")[0]}`,
    });
  }
  const files = options.files ?? new NodeFilesApi({ rootDir: project });
  let preset: SitePreset | undefined;
  if (config?.preset !== undefined) {
    const name = config.preset;
    if (typeof name !== "string" || !name)
      problems.push({ page: CONFIG, message: "preset must be a package name" });
    else {
      preset = await findPreset(project, name, options.presets ?? {});
      if (!preset || !Array.isArray(preset.rules))
        problems.push({
          page: CONFIG,
          message: `preset not found: ${name} (install it in the project)`,
        });
    }
  }
  problems.push(...(await checkSource({ files, config, rules: preset?.rules })));
  if (config && options.typecheck) problems.push(...(await options.typecheck({ project, config })));
  let pages = 0;
  if (await files.exists("/site/pages")) {
    for await (const info of files.list("/site/pages", { recursive: true }))
      if (info.kind === "file" && info.name.endsWith(".md")) pages++;
  }
  return { project, problems, pages };
}
