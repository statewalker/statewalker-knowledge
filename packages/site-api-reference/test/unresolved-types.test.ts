// `unresolvedImport`: a package whose dependencies are not installed (a git site's temporary
// checkout) still gets its pages. A missing type library (`types: ["node"]`) and a Node built-in
// import (`node:fs`) are uninstalled npm types too: warnings, not failures.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { runTypedoc } from "../src/typedoc.ts";

it("warns about a missing type library and a Node built-in, and still builds", async () => {
  const dir = mkdtempSync(join(tmpdir(), "typedoc-unresolved-"));
  mkdirSync(join(dir, "src"));
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: "@fixture/nodeish",
      version: "1.0.0",
      type: "module",
      exports: { ".": "./src/index.ts" },
    }),
  );
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { strict: true, module: "Preserve", noEmit: true, types: ["node"] },
      include: ["src"],
    }),
  );
  writeFileSync(
    join(dir, "src/index.ts"),
    'import { readFileSync } from "node:fs";\n/** Reads a file. */\nexport function read(path: string): string { return String(readFileSync(path)); }\n',
  );
  writeFileSync(join(dir, "README.md"), "# Node-ish\n");
  const warnings: string[] = [];
  const json = await runTypedoc(dir, { unresolvedImport: (w) => warnings.push(w) });
  expect(JSON.stringify(json)).toContain("Reads a file.");
  expect(warnings).toEqual([
    "unresolved type library 'node'",
    "unresolved import 'node:fs' (src/index.ts:1)",
  ]);
}, 120_000);
