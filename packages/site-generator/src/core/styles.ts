// Tailwind 4 `compile()` in any runtime: Tailwind's own stylesheet and notebook-kit's styles come
// from the package store (a FilesApi), and only the classes found in the site are generated.
import { compile } from "tailwindcss";
import { readText, tryReadText } from "./fs.ts";
import type { pinnedPackages } from "./packages.ts";

type Store = ReturnType<typeof pinnedPackages>;

/** Strings that could be utility classes, from HTML and component sources. */
export function candidates(texts: string[]): string[] {
  const out = new Set<string>();
  for (const t of texts) {
    for (const tok of t.split(/[\s"'`<>{}=;,]+/)) {
      if (tok.length > 0 && tok.length < 120 && /^[!-~]+$/.test(tok) && /[a-z]/.test(tok))
        out.add(tok);
    }
  }
  return [...out];
}

export async function buildCss(opts: {
  store: Store;
  pins: Record<string, string>;
  themeCss: string;
  overrideCss?: string;
  sources: string[];
}): Promise<string> {
  const tw = await opts.store.load("tailwindcss", opts.pins.tailwindcss);
  const kit = await opts.store.load(
    "@observablehq/notebook-kit",
    opts.pins["@observablehq/notebook-kit"],
  );
  const inputs = await opts.store.load("@observablehq/inputs", opts.pins["@observablehq/inputs"]);
  const inspector = await readText(kit.files, "/dist/src/styles/inspector.css");
  const kitInputs = (
    (await tryReadText(kit.files, "/dist/src/runtime/stdlib/inputs.css")) ?? ""
  ).replace(/@import url\([^)]*\);?/g, "");
  const inputsCss = await readText(inputs.files, "/dist/index.css");
  const input = [
    `@import "tailwindcss";`,
    inspector,
    inputsCss,
    kitInputs,
    opts.themeCss,
    opts.overrideCss ?? "",
  ].join("\n");
  const compiler = await compile(input, {
    base: "/",
    async loadStylesheet(id: string) {
      if (id === "tailwindcss")
        return { path: "/index.css", base: "/", content: await readText(tw.files, "/index.css") };
      const m = id.match(/^tailwindcss\/(.+)$/);
      if (m) return { path: `/${m[1]}`, base: "/", content: await readText(tw.files, `/${m[1]}`) };
      throw new Error(`stylesheet not found: ${id}`);
    },
  });
  return compiler.build(candidates(opts.sources));
}
