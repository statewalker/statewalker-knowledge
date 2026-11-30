// A git commit as a read-only FilesApi (the adapter the ADR moves into webrun-vcs).
import type { History, ObjectId } from "@statewalker/vcs-core";
import { readCommitTree } from "@statewalker/vcs-workspace/net";
import type {
  FileInfo,
  FileStats,
  FilesApi,
  ListOptions,
  ReadOptions,
} from "@statewalker/webrun-files";

const READ_ONLY = () => Promise.reject(new Error("read-only FilesApi: a git commit"));
const norm = (p: string) => p.replace(/\/+/g, "/").replace(/^\/|\/$/g, "");

export async function commitFilesApi(history: History, commitId: ObjectId): Promise<FilesApi> {
  const { files: flat } = await readCommitTree(history, commitId);
  const commit = await history.commits.load(commitId);
  const lastModified =
    ((commit as { committer?: { timestamp?: number } })?.committer?.timestamp ?? 0) * 1000;
  const fileIds = new Map<string, ObjectId>();
  const dirs = new Set<string>([""]);
  for (const [path, entry] of flat) {
    if ((entry.mode & 0o170000) !== 0o100000) continue; // regular files only
    fileIds.set(path, entry.id);
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  }
  const sizes = new Map<string, number>();
  const sizeOf = async (p: string) => {
    let s = sizes.get(p);
    if (s === undefined) {
      s = await history.blobs.size(fileIds.get(p) as ObjectId);
      sizes.set(p, s);
    }
    return s;
  };
  const sorted = [...new Set([...fileIds.keys(), ...dirs])].filter(Boolean).sort();

  const api: FilesApi = {
    async *read(path: string, options: ReadOptions = {}) {
      const id = fileIds.get(norm(path));
      if (!id) throw new Error(`file not found: ${path}`);
      const content = await history.blobs.load(id);
      if (!content) throw new Error(`blob missing: ${path}`);
      const start = options.start ?? 0;
      const end = options.length === undefined ? Number.POSITIVE_INFINITY : start + options.length;
      let at = 0;
      for await (const chunk of content as AsyncIterable<Uint8Array>) {
        const from = Math.max(start - at, 0);
        const to = Math.min(end - at, chunk.length);
        if (to > from) yield chunk.subarray(from, to);
        at += chunk.length;
        if (at >= end) break;
      }
    },
    async *list(path: string, options: ListOptions = {}): AsyncIterable<FileInfo> {
      const base = norm(path);
      const prefix = base ? `${base}/` : "";
      for (const p of sorted) {
        if (!p.startsWith(prefix)) continue;
        const rest = p.slice(prefix.length);
        if (!options.recursive && rest.includes("/")) continue;
        if (options.after && `/${p}` <= options.after && p <= options.after) continue;
        const name = rest.split("/").pop() as string;
        if (fileIds.has(p))
          yield { kind: "file", name, path: `/${p}`, size: await sizeOf(p), lastModified };
        else yield { kind: "directory", name, path: `/${p}` };
      }
    },
    async stats(path: string): Promise<FileStats | undefined> {
      const p = norm(path);
      if (fileIds.has(p)) return { kind: "file", size: await sizeOf(p), lastModified };
      if (dirs.has(p)) return { kind: "directory" };
      return undefined;
    },
    async exists(path: string) {
      const p = norm(path);
      return fileIds.has(p) || dirs.has(p);
    },
    write: READ_ONLY,
    mkdir: READ_ONLY,
    remove: READ_ONLY,
    move: READ_ONLY,
    copy: READ_ONLY,
  };
  return api;
}
