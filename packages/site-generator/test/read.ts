// Reading a FilesApi file in tests, with no Node API (the suite also runs in Chromium).
import type { FilesApi } from "@statewalker/webrun-files";

export async function readBytes(files: FilesApi, path: string): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for await (const c of files.read(path)) parts.push(c);
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  return bytes;
}

export const readText = async (files: FilesApi, path: string) =>
  new TextDecoder().decode(await readBytes(files, path));

export const toBase64 = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
