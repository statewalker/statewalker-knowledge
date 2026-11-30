#!/usr/bin/env -S node --experimental-strip-types
/**
 * site-generator build <repo> [--ref <ref>] [--path <project dir in repo>] [--out dist] [--preview]
 * site-generator check <repo> [--ref <ref>] [--path <project dir in repo>]
 *
 * <repo> is a local folder or any URL git can clone.
 */
import { parseArgs } from "node:util";
import { generate } from "./generate.ts";
import { resolveSource } from "./source.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    ref: { type: "string" },
    path: { type: "string" },
    out: { type: "string", default: "dist" },
    preview: { type: "boolean", default: false },
  },
});
const [command, repo] = positionals;
if (!["build", "check"].includes(command) || !repo) {
  console.error(
    "usage: site-generator build|check <repo> [--ref r] [--path p] [--out dist] [--preview]",
  );
  process.exit(2);
}
const started = Date.now();
const src = resolveSource(repo, { ref: values.ref, path: values.path });
const { pages, problems } = await generate(src, {
  out: values.out!,
  preview: values.preview,
  checkOnly: command === "check",
});
for (const p of problems) console.error(`✗ ${p.page}: ${p.message}`);
const cells = pages.reduce((n, p) => n + p.cells.length, 0);
console.log(
  `${problems.length ? "✗" : "✓"} ${command}: ${pages.length} pages, ${cells} live cells, ${problems.length} problems` +
    ` (${src.commit?.slice(0, 7) ?? "no commit"}, ${((Date.now() - started) / 1000).toFixed(1)} s)` +
    (command === "build" && !problems.length ? ` → ${values.out}` : ""),
);
process.exit(problems.length ? 1 : 0);
