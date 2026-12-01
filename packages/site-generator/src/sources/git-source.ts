// A repository as a site source: a webrun-vcs bare clone kept in a FilesApi (one folder per
// repository, fetched incrementally on later runs) and the files of one commit read as a
// read-only FilesApi (`commitFilesApi`). Fetching (`fetchGitSource`, the only step that sees a
// token) and reading (`readGitSource`, no network) are separate, so a host can fetch in a
// process that never runs site code and build in one that never holds a token. Isomorphic:
// webrun-vcs speaks smart HTTP over `fetch` (a browser needs a CORS-enabled git host or proxy).
import { createGitFilesBackend } from "@statewalker/vcs-store-files";
import {
  createRepositoryFacade,
  createTransportRefStore,
  fetch as gitFetch,
} from "@statewalker/vcs-transport";
import { commitFilesApi } from "@statewalker/vcs-workspace/net";
import type { FilesApi } from "@statewalker/webrun-files";

export interface GitSourceOptions {
  /** The remote's smart-HTTP URL. */
  url: string;
  /**
   * A branch or tag name, or a full ref (`refs/heads/x`). Default: the remote's default branch
   * (its HEAD).
   */
  ref?: string;
  /** Where the bare clone lives: one FilesApi per repository, kept between runs. */
  store: FilesApi;
  /**
   * A token for a private remote, sent as the HTTP Basic password of the git requests only: it
   * never reaches the files, the build or `fetch`.
   */
  token?: string;
  /** The `fetch` the git requests go through. Default: the global one. */
  fetch?: (request: Request) => Promise<Response>;
}

export interface GitSource {
  /** The commit's files, read-only. */
  files: FilesApi;
  /** The commit built from. */
  commit: string;
  /** The remote ref it was read from (`refs/heads/main`). */
  ref: string;
  /** Objects received by this run's fetch (0 when the clone was up to date). */
  objectsFetched: number;
}

export interface FetchedGitSource {
  /** The commit the remote ref is at. */
  commit: string;
  /** The remote ref fetched (`refs/heads/main`). */
  ref: string;
  /** Objects received by this fetch (0 when the clone was up to date). */
  objectsFetched: number;
}

/** A bare clone that does not hold the ref (or its commit) asked for: it was never fetched. */
export class GitCloneMissingError extends Error {
  readonly url: string;
  readonly ref: string;
  constructor(url: string, ref: string, reason: string) {
    super(`${url}: ${reason}`);
    this.name = "GitCloneMissingError";
    this.url = url;
    this.ref = ref;
  }
}

/** Where a remote ref is kept in the bare clone. */
const LOCAL = "refs/site-generator/";

/** The remote refs `ref` may name, in the order git's DWIM tries them. */
function candidates(ref: string | undefined): string[] {
  if (ref === undefined || ref === "HEAD") return ["HEAD"];
  if (ref.startsWith("refs/")) return [ref];
  return [`refs/heads/${ref}`, `refs/tags/${ref}`];
}

/** Creates or updates the bare clone in `store` with `ref`'s commit (depth 1). */
export async function fetchGitSource(o: GitSourceOptions): Promise<FetchedGitSource> {
  const exists = await o.store.exists("/HEAD");
  const { history } = await createGitFilesBackend({ files: o.store, gitDir: ".", create: !exists });
  const repository = createRepositoryFacade({ history });
  const refStore = createTransportRefStore(history.refs);
  // One fetch per candidate: a refspec whose source the remote lacks fails the whole fetch.
  for (const name of candidates(o.ref)) {
    let objectsFetched: number;
    try {
      const result = await gitFetch({
        url: o.url,
        repository,
        refStore,
        refspecs: [`+${name}:${LOCAL}${name}`],
        depth: 1,
        auth: o.token === undefined ? undefined : { token: o.token },
        fetchImpl: o.fetch,
        timeout: 120_000,
      });
      objectsFetched = result.packObjects;
    } catch (error) {
      if (/couldn't find remote ref/.test((error as Error).message)) continue;
      throw error;
    }
    const local = (await history.refs.resolve(`${LOCAL}${name}`)) as
      | { objectId?: string }
      | undefined;
    if (!local?.objectId) continue;
    return { commit: local.objectId, ref: name, objectsFetched };
  }
  throw new Error(`${o.url}: ref ${o.ref ?? "HEAD"} not found`);
}

/**
 * Reads `ref`'s commit from the bare clone in `store`, with no network: throws
 * `GitCloneMissingError` when `fetchGitSource` has not fetched it there.
 */
export async function readGitSource(
  o: Pick<GitSourceOptions, "url" | "ref" | "store">,
): Promise<Omit<GitSource, "objectsFetched">> {
  const asked = o.ref ?? "HEAD";
  if (!(await o.store.exists("/HEAD")))
    throw new GitCloneMissingError(o.url, asked, "no clone of this repository");
  const { history } = await createGitFilesBackend({ files: o.store, gitDir: "." });
  for (const name of candidates(o.ref)) {
    const local = (await history.refs.resolve(`${LOCAL}${name}`)) as
      | { objectId?: string }
      | undefined;
    if (!local?.objectId) continue;
    let tree: Awaited<ReturnType<typeof commitFilesApi>>;
    try {
      tree = await commitFilesApi(history, local.objectId);
    } catch {
      throw new GitCloneMissingError(
        o.url,
        asked,
        `the clone lacks commit ${local.objectId} of ref ${asked}`,
      );
    }
    // vcs-utils declares FileInfo as one shape where webrun-files has one per kind: the same
    // objects at run time.
    const files = tree as unknown as FilesApi;
    return { files, commit: tree.commitId ?? local.objectId, ref: name };
  }
  throw new GitCloneMissingError(o.url, asked, `the clone has no ref ${asked}`);
}

/** Fetches `ref` into the bare clone, then reads its commit: `fetchGitSource` + `readGitSource`. */
export async function openGitSource(o: GitSourceOptions): Promise<GitSource> {
  const fetched = await fetchGitSource(o);
  const read = await readGitSource({ url: o.url, ref: fetched.ref, store: o.store });
  return { ...read, objectsFetched: fetched.objectsFetched };
}
