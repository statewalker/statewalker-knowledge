/**
 * The Node side of reading sites from a registry: the registry read from a path or an https
 * URL (which may name https git remotes only), local repositories read from disk (with the
 * commit their checkout is at, read through webrun-vcs, no native git), bare clones kept in one
 * folder per repository, and private remotes' tokens read from the environment of the `fetch`
 * command, the only one that reads them.
 */
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createGitFilesBackend } from "@statewalker/vcs-store-files";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import {
  isGitUrl,
  parseSiteRegistry,
  type SiteEntry,
  type SiteRegistry,
} from "../sources/registry.ts";
import type { SourceHost } from "../sources/site-source.ts";

export interface LoadedRegistry {
  registry: SiteRegistry;
  /** The folder local paths are relative to: the registry file's, or the current directory. */
  base: string;
}

/**
 * Reads the registry from a path or an http(s) URL. A registry fetched over the network is only
 * taken over https and may name https git remotes only: a local path in it (absolute or `../..`)
 * would be read, mounted and run from this machine, a plain http remote could be rewritten on the
 * way. Nor may it name a `tokenEnv`: it would pick which of this machine's variables is sent to
 * which host.
 */
export async function loadRegistry(
  uri: string,
  opts: { fetch?: (input: string) => Promise<Response> } = {},
): Promise<LoadedRegistry> {
  if (isGitUrl(uri)) {
    if (!uri.startsWith("https://"))
      throw new Error(`${uri}: a remote registry is read over https only`);
    const response = await (opts.fetch ?? fetch)(uri);
    if (!response.ok) throw new Error(`${uri}: HTTP ${response.status}`);
    const registry = parseSiteRegistry(await response.text());
    for (const site of registry.sites) {
      const specs = [
        [`sites.${site.name}`, site] as const,
        ...Object.entries(site.sources ?? {}).map(
          ([name, spec]) => [`sites.${site.name}.sources.${name}`, spec] as const,
        ),
      ];
      for (const [where, spec] of specs) {
        if (!isGitUrl(spec.repo))
          throw new Error(
            `sites.json: ${where}.repo must be a git URL in a registry read from ${uri}, got ${spec.repo}`,
          );
        if (!spec.repo.startsWith("https://"))
          throw new Error(
            `sites.json: ${where}.repo must be an https URL in a registry read from ${uri}, got ${spec.repo}`,
          );
        // The registry's author would choose which of this machine's variables goes to which host.
        if (spec.tokenEnv !== undefined)
          throw new Error(
            `sites.json: ${where}.tokenEnv is not allowed in a registry read from ${uri}: keep a registry naming private remotes in a file`,
          );
      }
    }
    return { registry, base: process.cwd() };
  }
  const path = resolve(uri.startsWith("file://") ? new URL(uri).pathname : uri);
  return { registry: parseSiteRegistry(readFileSync(path, "utf8")), base: dirname(path) };
}

/** The local repositories a registry names, resolved: the folders an `--out` must not hold. */
export function localRepositories({ registry, base }: LoadedRegistry): string[] {
  const dirs: string[] = [];
  for (const site of registry.sites) {
    for (const spec of [site, ...Object.values(site.sources ?? {})]) {
      if (!isGitUrl(spec.repo)) dirs.push(resolve(base, spec.repo));
    }
  }
  return dirs;
}

/** The variables the given sites (and their sources) name in `tokenEnv`, in registry order. */
export function tokenVariables(sites: SiteEntry[]): string[] {
  const names = new Set<string>();
  for (const site of sites) {
    for (const spec of [site, ...Object.values(site.sources ?? {})]) {
      if (spec.tokenEnv !== undefined) names.add(spec.tokenEnv);
    }
  }
  return [...names];
}

/** The tokens the given sites name, read from `env`: for the `fetch` command only. */
export function readTokens(sites: SiteEntry[], env: NodeJS.ProcessEnv): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const name of tokenVariables(sites)) {
    const value = env[name];
    if (value) tokens.set(name, value);
  }
  return tokens;
}

/** The commit a local checkout's HEAD is at, or undefined when it is no git checkout. */
async function localCommit(dir: string): Promise<string | undefined> {
  const gitDir = join(dir, ".git");
  if (!existsSync(gitDir) || !statSync(gitDir).isDirectory()) return undefined;
  try {
    const { history } = await createGitFilesBackend({
      files: new NodeFilesApi({ rootDir: gitDir }),
      gitDir: ".",
    });
    const head = (await history.refs.resolve("HEAD")) as { objectId?: string } | undefined;
    return head?.objectId;
  } catch {
    return undefined;
  }
}

/** Bare clones in `reposDir/<url, encoded>/`; `tokens` only for the `fetch` command's host. */
export function nodeSourceHost(opts: {
  base: string;
  reposDir: string;
  tokens?: Map<string, string>;
  fetch?: (request: Request) => Promise<Response>;
  log?: (message: string) => void;
}): SourceHost {
  return {
    async local(repo) {
      const dir = resolve(opts.base, repo);
      if (!existsSync(dir) || !statSync(dir).isDirectory())
        throw new Error(`${repo}: no such folder (${dir})`);
      return { files: new NodeFilesApi({ rootDir: dir }), commit: await localCommit(dir) };
    },
    async store(url) {
      const dir = join(opts.reposDir, encodeURIComponent(url));
      mkdirSync(dir, { recursive: true });
      return new NodeFilesApi({ rootDir: dir });
    },
    token: (name) => opts.tokens?.get(name),
    fetch: opts.fetch,
    log: opts.log,
  };
}
