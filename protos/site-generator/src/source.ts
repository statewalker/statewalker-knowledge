import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export interface Source {
  /** The checkout (or local folder) the project lives in. */
  repoDir: string;
  /** The project root inside it: the folder holding `site/`. */
  projectDir: string;
  repo: string;
  ref?: string;
  commit?: string;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/**
 * The source adapter: turns `repo` (a local folder, or any URL git can clone) plus a ref
 * into a local directory. The generator's core only ever sees the directory.
 */
export function resolveSource(repo: string, opts: { ref?: string; path?: string } = {}): Source {
  let repoDir: string;
  if (existsSync(repo)) {
    repoDir = resolve(repo);
  } else {
    repoDir = mkdtempSync(join(tmpdir(), "site-src-"));
    const args = ["clone", "--quiet", "--depth", "1"];
    if (opts.ref) args.push("--branch", opts.ref);
    args.push(repo, repoDir);
    execFileSync("git", args, { stdio: "inherit" });
  }
  let commit: string | undefined;
  try {
    commit = git(repoDir, "rev-parse", "HEAD");
  } catch {
    commit = undefined;
  }
  const projectDir = resolve(repoDir, opts.path ?? ".");
  if (!existsSync(join(projectDir, "site", "site.config.ts"))) {
    throw new Error(`No site/site.config.ts under ${projectDir}`);
  }
  return { repoDir, projectDir, repo, ref: opts.ref, commit };
}
