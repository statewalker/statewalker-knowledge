// Check mode's entry: every page of a project's `site/pages/`, with the config's workspace
// packages, as problems in site-checks' shape.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { typecheckPages } from "./check.ts";

export interface TypecheckProblem {
  page: string;
  message: string;
}

export interface TypecheckProjectOptions {
  /** The project folder (it holds `site/`). */
  project: string;
  /** The site config: its `packages` are the workspace packages cells import. */
  config: { packages?: Record<string, string> };
  /** More import paths: a TypeScript `paths` pattern -> absolute file patterns. */
  paths?: Record<string, string[]>;
}

function markdownFiles(dir: string, out: string[] = []): string[] {
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return out;
  }
  for (const name of names) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) markdownFiles(path, out);
    else if (name.endsWith(".md")) out.push(path);
  }
  return out;
}

/** The type errors of a project's live cells: `type error (line L:C): TSnnnn message`. */
export function typecheckProject(o: TypecheckProjectOptions): TypecheckProblem[] {
  const project = resolve(o.project);
  const pages = markdownFiles(join(project, "site/pages")).map((file) => ({
    path: relative(project, file),
    text: readFileSync(file, "utf8"),
  }));
  const problems: TypecheckProblem[] = [];
  const result = typecheckPages({
    projectDir: project,
    pages,
    packages: o.config.packages,
    paths: o.paths,
  });
  for (const [page, list] of result)
    for (const d of list)
      problems.push({
        page,
        message: `type error (line ${d.line}:${d.column}): TS${d.code} ${d.message}`,
      });
  return problems;
}
