// A registry entry opened as the project a build reads: its repository (a bare clone's commit or
// a local folder) at its `path`, with each extra source mounted read-only under `sources/<name>/`.
// Isomorphic: what is host-specific (local folders, where bare clones live, secrets) comes in
// through `SourceHost`.
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi, readOnly } from "@statewalker/webrun-files-composite";
import { openGitSource } from "./git-source.ts";
import { isGitUrl, type SiteEntry, type SourceSpec } from "./registry.ts";

export interface SourceHost {
  /** A local repository, as the registry names it: its files and, when known, its commit. */
  local(repo: string): Promise<{ files: FilesApi; commit?: string }>;
  /** The FilesApi that keeps the bare clone of `url` between runs. */
  store(url: string): Promise<FilesApi>;
  /** The secret a spec's `tokenEnv` names. */
  token?(name: string): string | undefined;
  /** The `fetch` the git requests go through (not the build's). */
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
  /** Objects this run fetched (git only). */
  objectsFetched?: number;
}

export interface OpenedSite {
  /** The project with its sources mounted under `sources/<name>/`: `generate`'s `source`. */
  files: FilesApi;
  project: OpenedSource;
  sources: Record<string, OpenedSource>;
}

export async function openSource(spec: SourceSpec, host: SourceHost): Promise<OpenedSource> {
  let token: string | undefined;
  if (spec.tokenEnv !== undefined) {
    token = host.token?.(spec.tokenEnv);
    if (!token) throw new Error(`${spec.repo}: the token ${spec.tokenEnv} is not set`);
  }
  let opened: OpenedSource;
  if (isGitUrl(spec.repo)) {
    const git = await openGitSource({
      url: spec.repo,
      ref: spec.ref,
      store: await host.store(spec.repo),
      token,
      fetch: host.fetch,
    });
    host.log?.(
      `${spec.repo} ${git.ref} ${git.commit.slice(0, 7)} (${git.objectsFetched} objects fetched)`,
    );
    opened = { ...git, repo: spec.repo };
  } else {
    const local = await host.local(spec.repo);
    opened = { files: readOnly(local.files), commit: local.commit, repo: spec.repo };
  }
  const path = (spec.path ?? "").replace(/^\/+|\/+$/g, "");
  if (path && path !== ".") {
    if ((await opened.files.stats(`/${path}`))?.kind !== "directory")
      throw new Error(`${spec.repo}: path ${path} is not a folder`);
    opened.files = new CompositeFilesApi(opened.files, `/${path}`);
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
