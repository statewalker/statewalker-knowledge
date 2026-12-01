// The site's CSS: webrun-tailwind's used-classes mode (Tailwind 4 in any runtime, its own
// stylesheets shipped with the package), over notebook-kit's styles from the package store and the
// theme's tokens. Only the classes found in the site are generated.
import { compileTailwind } from "@statewalker/webrun-tailwind";
import { readText, tryReadText } from "./fs.ts";
import type { pinnedPackages } from "./packages.ts";

type Store = ReturnType<typeof pinnedPackages>;

export async function buildCss(opts: {
  store: Store;
  pins: Record<string, string>;
  themeCss: string;
  /** The preset's tokens: after the theme, before the override. */
  presetCss?: string;
  overrideCss?: string;
  /** Texts the classes are found in: the pages' HTML and cells, the theme's and site's components. */
  sources: string[];
}): Promise<string> {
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
  const css = [
    `@import "tailwindcss";`,
    inspector,
    inputsCss,
    kitInputs,
    opts.themeCss,
    opts.presetCss ?? "",
    opts.overrideCss ?? "",
  ].join("\n");
  return compileTailwind({ css, sources: opts.sources });
}
