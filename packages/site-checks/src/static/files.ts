// FilesApi helpers. Nothing under `static/` imports from Node: the checks run in a browser too.
import type { FilesApi } from "@statewalker/webrun-files";

const dec = new TextDecoder();

export async function readText(files: FilesApi, path: string): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of files.read(path)) {
    parts.push(chunk);
    size += chunk.length;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return dec.decode(out);
}

/** Every file path under `dir`, sorted, relative to `dir` (no leading slash). */
export async function listFiles(files: FilesApi, dir: string): Promise<string[]> {
  if (!(await files.exists(dir))) return [];
  const base = dir.replace(/\/+$/, "");
  const out: string[] = [];
  for await (const info of files.list(dir, { recursive: true })) {
    if (info.kind === "file") out.push(info.path.slice(base.length + 1));
  }
  return out.sort();
}

/** `a/b/../c` -> `a/c`; `undefined` when the path climbs out of the root. */
export function normalize(path: string): string | undefined {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return undefined;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}
