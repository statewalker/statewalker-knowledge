// The static checks of a project on disk: find the project, import its config, check its files.
import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import { checkSource, type Problem, type SiteConfigLike } from "../static/check-source.ts";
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

/** Runs the static checks on the project that holds (or is) `dir`. */
export async function checkProject(dir: string): Promise<ProjectReport> {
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
  const files = new NodeFilesApi({ rootDir: project });
  problems.push(...(await checkSource({ files, config })));
  let pages = 0;
  if (await files.exists("/site/pages")) {
    for await (const info of files.list("/site/pages", { recursive: true }))
      if (info.kind === "file" && info.name.endsWith(".md")) pages++;
  }
  return { project, problems, pages };
}
