// Pinned packages whose code breaks the site's strict CSP (`_headers`: no `unsafe-eval`, no
// inline event handlers), patched as they are loaded so live cells run under it:
// - htl writes a function attribute (`onsubmit=${fn}`) as an `onsubmit=::N` placeholder, which
//   Chromium reports as an inline handler the moment the markup is parsed, before htl replaces
//   it, for every Inputs form; it is written as htl's object spread (`::N=''`, then
//   `element.onsubmit = fn`) instead, so no `on*` attribute is ever parsed;
// - d3-dsv builds each CSV/TSV row object with `new Function`; a closure does the same.
// A patch that no longer matches fails the build, so a pin bump cannot drop one silently.
import type { Mount } from "@statewalker/webrun-bundler";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { listFiles, readBytes, readText, writeBytes, writeText } from "./fs.ts";

interface Patch {
  file: string;
  from: string;
  to: string;
}

const PATCHES: Record<string, Patch[]> = {
  htl: [
    {
      file: "/dist/index.js",
      from: `if ((name === "style" && isObjectLiteral(value)) || typeof value === "function") {`,
      to: `if (typeof value === "function") {
                                string = string.slice(0, attributeNameStart - strings[j].length) + \`::\${j}=''\`;
                                values[j] = { [name.toLowerCase()]: value };
                                nodeFilter |= SHOW_ELEMENT;
                                break;
                            }
                            if (name === "style" && isObjectLiteral(value)) {`,
    },
  ],
  "d3-dsv": [
    {
      file: "/dist/d3-dsv.mjs",
      from: `function objectConverter(columns) {
  return new Function("d", "return {" + columns.map(function(name, i) {
    return JSON.stringify(name) + ": d[" + i + "] || \\"\\"";
  }).join(",") + "}");
}`,
      to: `function objectConverter(columns) {
  return function(d) {
    var o = {};
    for (var i = 0; i < columns.length; ++i) o[columns[i]] = d[i] || "";
    return o;
  };
}`,
    },
  ],
};

/** The package with its CSP patches applied, or the package itself when it needs none. */
export async function cspSafe(mount: Mount): Promise<Mount> {
  const name = mount.manifest?.name;
  const patches = name ? PATCHES[name] : undefined;
  if (!patches) return mount;
  const files = new MemFilesApi();
  const root = mount.root.replace(/\/+$/, "");
  for (const rel of await listFiles(mount.files, root || "/")) {
    await writeBytes(files, `/${rel}`, await readBytes(mount.files, `${root}/${rel}`));
  }
  for (const p of patches) {
    const text = await readText(files, p.file);
    if (!text.includes(p.from)) {
      throw new Error(`${mount.prefix}${p.file}: the CSP patch no longer applies`);
    }
    await writeText(files, p.file, text.replace(p.from, p.to));
  }
  return { ...mount, files, root: "/" };
}
