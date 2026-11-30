// A repository as a site source: a bare clone kept in a FilesApi (fetched incrementally on later
// runs) and the files of one commit exposed as a read-only FilesApi. Isomorphic: webrun-vcs speaks
// smart HTTP over the global fetch (browsers need a CORS-enabled git host or proxy).
import { createGitFilesBackend } from "@statewalker/vcs-store-files";
import {
  createRepositoryFacade,
  createTransportRefStore,
  fetch as gitFetch,
} from "@statewalker/vcs-transport";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { commitFilesApi } from "./commit-files.ts";

export interface GitSource {
  files: FilesApi;
  commit: string;
  fetched: boolean;
}

export async function openGitSource(opts: {
  url: string;
  ref?: string;
  /** Project folder inside the repository. */
  path?: string;
  /** Where the bare repository lives (one folder per repository). */
  store: FilesApi;
  depth?: number;
}): Promise<GitSource> {
  const branch = opts.ref ?? "main";
  const exists = await opts.store.exists("/HEAD");
  const { history } = await createGitFilesBackend({
    files: opts.store,
    gitDir: ".",
    create: !exists,
  });
  const local = `refs/remotes/origin/${branch}`;
  const result = await gitFetch({
    url: opts.url,
    repository: createRepositoryFacade({ history }),
    refStore: createTransportRefStore(history.refs),
    refspecs: [`+refs/heads/${branch}:${local}`],
    depth: opts.depth ?? 1,
  });
  const ref = await history.refs.resolve(local);
  const commit = (ref as { objectId?: string } | undefined)?.objectId;
  if (!commit) throw new Error(`${opts.url}: branch ${branch} not found`);
  const all = await commitFilesApi(history, commit);
  const files = opts.path && opts.path !== "." ? new CompositeFilesApi(all, `/${opts.path}`) : all;
  return { files, commit, fetched: result.refUpdates.length > 0 };
}
