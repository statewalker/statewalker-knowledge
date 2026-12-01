// Type checks notebook pages on disk with TypeScript's compiler API: each page's cells become one
// virtual module beside the page (so its imports resolve as the page's do), the project's workspace
// packages resolve to their sources, and errors map back to Markdown lines.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { type CellModule, cellModule, pageCells } from "./cells.ts";

export interface CellDiagnostic {
  /** 1-based Markdown line and column. */
  line: number;
  column: number;
  /** TypeScript's error code (`2345`). */
  code: number;
  message: string;
}

export interface TypecheckPagesOptions {
  /** The project folder (it holds `site/`), on disk. */
  projectDir: string;
  /** Pages: project-relative path and text. */
  pages: { path: string; text: string }[];
  /** Workspace packages cells import: name -> project-relative source entry. */
  packages?: Record<string, string>;
  /** More import paths: a TypeScript `paths` pattern -> absolute file patterns. */
  paths?: Record<string, string[]>;
}

/** This package's folder: imports a project cannot resolve (React's types) are tried from here. */
const OWN_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Every page's diagnostics by its path (an empty list for a clean page). */
export function typecheckPages(o: TypecheckPagesOptions): Map<string, CellDiagnostic[]> {
  const projectDir = resolve(o.projectDir);
  const modules = new Map<string, { page: string; module: CellModule }>();
  for (const page of o.pages) {
    const module = cellModule(pageCells(page.text));
    if (!module.segments.length) continue;
    const file = join(projectDir, `${page.path}.cells.${module.tsx ? "tsx" : "ts"}`);
    modules.set(file, { page: page.path, module });
  }
  const result = new Map<string, CellDiagnostic[]>(o.pages.map((p) => [p.path, []]));
  if (!modules.size) return result;

  const paths: Record<string, string[]> = { "@site/*": [join(projectDir, "site/*")] };
  for (const [name, entry] of Object.entries(o.packages ?? {}))
    paths[name] = [join(projectDir, entry)];
  Object.assign(paths, o.paths);
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noImplicitAny: false,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    allowJs: true,
    noEmit: true,
    types: [],
    paths,
  };
  const host = ts.createCompilerHost(options, true);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const getSourceFile = host.getSourceFile.bind(host);
  host.readFile = (f) => modules.get(resolve(f))?.module.code ?? readFile(f);
  host.fileExists = (f) => modules.has(resolve(f)) || fileExists(f);
  host.getSourceFile = (f, lang, onError, create) => {
    const m = modules.get(resolve(f));
    return m
      ? ts.createSourceFile(f, m.module.code, lang, true)
      : getSourceFile(f, lang, onError, create);
  };
  const fallback = join(OWN_DIR, "index.ts");
  const moduleHost: ts.ModuleResolutionHost = host;
  host.resolveModuleNameLiterals = (literals, containingFile, redirect, opts) =>
    literals.map((lit) => {
      const found = ts.resolveModuleName(
        lit.text,
        containingFile,
        opts,
        moduleHost,
        undefined,
        redirect,
      );
      if (found.resolvedModule) return found;
      return ts.resolveModuleName(lit.text, fallback, opts, moduleHost, undefined, redirect);
    });

  const program = ts.createProgram([...modules.keys()], options, host);
  for (const [file, { page, module }] of modules) {
    const sf = program.getSourceFile(file);
    if (!sf) continue;
    const list = result.get(page) ?? [];
    for (const d of [
      ...program.getSyntacticDiagnostics(sf),
      ...program.getSemanticDiagnostics(sf),
    ]) {
      const at = sf.getLineAndCharacterOfPosition(d.start ?? 0);
      const line = at.line + 1;
      const seg = [...module.segments].reverse().find((s) => s.start <= line);
      const inCell = seg && line - seg.start < seg.cell.code.split("\n").length;
      list.push({
        line: inCell ? seg.cell.line + (line - seg.start) : 0,
        column: at.character + 1,
        code: d.code,
        message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
      });
    }
    list.sort((a, b) => a.line - b.line || a.column - b.column);
    result.set(page, list);
  }
  return result;
}
