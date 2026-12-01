// The page's script: the Seam 1 suite (bundle.ts adds its files after this module) and the
// browser host's build of a project, both called by the test's Node side through `globalThis`.
import { generateInBrowser, opfsFolder } from "../../src/hosts/browser.ts";
import { readBytes, toBase64 } from "../../test/read.ts";
import { filesFrom, prepare } from "./seam-env.browser.ts";
import { runCollected } from "./vitest-shim.ts";

const api = {
  /** Runs the whole Seam 1 suite in this tab. */
  async runSeam1(input: { wasmURL: string; theme: Record<string, string> }) {
    await prepare(input);
    return runCollected();
  },
  /** Builds a project with the browser host into OPFS; returns the site as `path -> base64`. */
  async buildInTab(input: {
    wasmURL: string;
    theme: Record<string, string>;
    project: Record<string, string>;
  }) {
    const out = await opfsFolder(`site-${Date.now()}`);
    const result = await generateInBrowser({
      wasmURL: input.wasmURL,
      source: await filesFrom(input.project),
      theme: await filesFrom(input.theme),
      out,
      cache: await opfsFolder("site-generator-packages"),
    });
    const files: Record<string, string> = {};
    for await (const e of out.list("/", { recursive: true }))
      if (e.kind === "file") files[e.path] = toBase64(await readBytes(out, e.path));
    return { problems: result.problems, files };
  },
};

Object.assign(globalThis, { seam1: api });
export type Seam1Page = typeof api;
