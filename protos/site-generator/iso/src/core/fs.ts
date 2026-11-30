// FilesApi helpers used by the core. No `node:*` imports anywhere under `core/`.
import type { FilesApi } from "@statewalker/webrun-files";

const enc = new TextEncoder();
const dec = new TextDecoder();

export async function readBytes(files: FilesApi, path: string): Promise<Uint8Array> {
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
  return out;
}

export async function readText(files: FilesApi, path: string): Promise<string> {
  return dec.decode(await readBytes(files, path));
}

export async function tryReadText(files: FilesApi, path: string): Promise<string | undefined> {
  return (await files.exists(path)) ? readText(files, path) : undefined;
}

export async function writeBytes(files: FilesApi, path: string, bytes: Uint8Array): Promise<void> {
  await files.write(path, [bytes]);
}

export async function writeText(files: FilesApi, path: string, text: string): Promise<void> {
  await files.write(path, [enc.encode(text)]);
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

export async function copyTree(from: FilesApi, fromDir: string, to: FilesApi, toDir: string) {
  for (const rel of await listFiles(from, fromDir)) {
    await writeBytes(to, `${toDir}/${rel}`, await readBytes(from, `${fromDir}/${rel}`));
  }
}

/** Imports an ES module from source text: works in Node and in browsers. */
export async function importCode<T>(code: string): Promise<T> {
  const g = globalThis as { Blob?: typeof Blob; URL?: typeof URL; process?: unknown };
  if (typeof g.process === "undefined" && g.Blob && g.URL?.createObjectURL) {
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    try {
      return (await import(/* @vite-ignore */ url)) as T;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const b64 = toBase64(enc.encode(code));
  return (await import(/* @vite-ignore */ `data:text/javascript;base64,${b64}`)) as T;
}

/** btoa over arbitrary bytes, in chunks (String.fromCharCode has an argument limit). */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}
