// A registry entry opened as the project a build reads: its repository (a bare clone's commit or
// a local folder) at its `path`, with each extra source mounted read-only under `sources/<name>/`.
// Two steps: `fetchSite` updates the bare clones of an entry's git repositories (the only step
// that takes tokens and uses the network), `openSite` reads them with no network and no token.
// A host runs them in separate processes: site code runs in the one that opens, so it must never
// have held a token. Isomorphic: what is host-specific (local folders, where bare clones live,
// secrets) comes in through `SourceHost`.
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi, readOnly } from "@statewalker/webrun-files-composite";
import { type FetchedGitSource, fetchGitSource, readGitSource } from "./git-source.ts";
import { isGitUrl, type SiteEntry, type SourceSpec } from "./registry.ts";

export interface SourceHost {
  /** A local repository, as the registry names it: its files and, when known, its commit. */
  local(repo: string): Promise<{ files: FilesApi; commit?: string }>;
  /** The FilesApi that keeps the bare clone of `url` between runs. */
  store(url: string): Promise<FilesApi>;
  /** The secret a spec's `tokenEnv` names (`fetchSite` only). */
  token?(name: string): string | undefined;
  /** The `fetch` the git requests go through (`fetchSite` only). */
  fetch?: (request: Request) => Promise<Response>;
  log?(message: string): void;
}

export interface OpenedSource {
  /** The files at the spec's `path`, read-only. */
  files: FilesApi;
  repo: string;
  /** The commit read (a git source; a local one when the host knows it). */
  commit?: string;
  /** The remote ref read (git only). */
  ref?: string;
  /** The whole repository (at its root), read-only: what `files` is a folder of. */
  repository: FilesApi;
  /** The folder of `repository` that `files` shows (`""` for the root). */
  path: string;
}

export interface OpenedSite {
  /** The project with its sources mounted under `sources/<name>/`: `generate`'s `source`. */
  files: FilesApi;
  project: OpenedSource;
  sources: Record<string, OpenedSource>;
}

/**
 * Updates the bare clone of a git spec (a local one has nothing to fetch). The spec's token, when
 * it names one, goes to the git requests only.
 */
export async function fetchSource(
  spec: SourceSpec,
  host: SourceHost,
): Promise<FetchedGitSource | undefined> {
  if (!isGitUrl(spec.repo)) return undefined;
  let token: string | undefined;
  if (spec.tokenEnv !== undefined) {
    token = host.token?.(spec.tokenEnv);
    if (!token) throw new Error(`${spec.repo}: the token ${spec.tokenEnv} is not set`);
  }
  const git = await fetchGitSource({
    url: spec.repo,
    ref: spec.ref,
    store: await host.store(spec.repo),
    token,
    fetch: host.fetch,
  });
  host.log?.(
    `${spec.repo} ${git.ref} ${git.commit.slice(0, 7)} (${git.objectsFetched} objects fetched)`,
  );
  return git;
}

/** Updates the bare clones of an entry's repository and of its sources. */
export async function fetchSite(entry: SiteEntry, host: SourceHost): Promise<void> {
  for (const spec of [entry, ...Object.values(entry.sources ?? {})]) await fetchSource(spec, host);
}

/**
 * Opens a spec with no network and no token: a git spec from the bare clone `fetchSource` keeps
 * (`GitCloneMissingError` when it was not fetched), a local one from its folder.
 */
export async function openSource(spec: SourceSpec, host: SourceHost): Promise<OpenedSource> {
  let opened: OpenedSource;
  if (isGitUrl(spec.repo)) {
    const git = await readGitSource({
      url: spec.repo,
      ref: spec.ref,
      store: await host.store(spec.repo),
    });
    opened = { ...git, repo: spec.repo, repository: git.files, path: "" };
  } else {
    const local = await host.local(spec.repo);
    const files = readOnly(local.files);
    opened = { files, commit: local.commit, repo: spec.repo, repository: files, path: "" };
  }
  const path = (spec.path ?? "").replace(/^\/+|\/+$/g, "");
  if (path && path !== ".") {
    if ((await opened.files.stats(`/${path}`))?.kind !== "directory")
      throw new Error(`${spec.repo}: path ${path} is not a folder`);
    opened.files = new CompositeFilesApi(opened.files, `/${path}`);
    opened.path = path;
  }
  return opened;
}

export async function openSite(entry: SiteEntry, host: SourceHost): Promise<OpenedSite> {
  const project = await openSource(entry, host);
  const sources: Record<string, OpenedSource> = {};
  let files: FilesApi = project.files;
  const specs = Object.entries(entry.sources ?? {});
  if (specs.length) {
    let composite = new CompositeFilesApi(project.files);
    for (const [name, spec] of specs) {
      sources[name] = await openSource(spec, host);
      composite = composite.mount(`/sources/${name}`, sources[name].files);
    }
    files = composite;
  }
  return { files, project, sources };
}
