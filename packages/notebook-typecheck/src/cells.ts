// The live cells of a notebook page, and the module they are checked as: every ts/tsx cell in an
// order where each comes after the cells whose names it uses (a reactive notebook runs them so),
// js/jsx cells reduced to their names (typed `any`), the notebook built-ins declared.
import ts from "typescript";

export type CellMode = "js" | "ts" | "jsx" | "tsx";

export interface Cell {
  mode: CellMode;
  code: string;
  /** 1-based Markdown line of the cell's first code line. */
  line: number;
}

const MODES: Record<string, CellMode> = {
  js: "js",
  javascript: "js",
  ts: "ts",
  typescript: "ts",
  jsx: "jsx",
  tsx: "tsx",
};

/** The page's js, ts, jsx and tsx cells (snippet fences, `src="…"`, are shown, never run). */
export function pageCells(markdown: string): Cell[] {
  const lines = markdown.split(/\r?\n/);
  const out: Cell[] = [];
  let open: { mark: string; info: string; line: number; body: string[] } | undefined;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? "";
    if (!open) {
      const m = l.match(/^ {0,3}(`{3,}|~{3,})\s*(.*)$/);
      if (m) open = { mark: m[1] ?? "```", info: (m[2] ?? "").trim(), line: i + 2, body: [] };
      continue;
    }
    const close = l.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
    if (close && close[1]?.[0] === open.mark[0] && (close[1]?.length ?? 0) >= open.mark.length) {
      const [lang = "", ...rest] = open.info.split(/\s+/);
      const mode = MODES[lang.toLowerCase()];
      if (mode && !/\bsrc="/.test(rest.join(" ")))
        out.push({ mode, code: open.body.join("\n"), line: open.line });
      open = undefined;
    } else open.body.push(l);
  }
  return out;
}

/** notebook-kit's built-ins a cell may use without importing them, typed loosely. */
const BUILTINS: Record<string, string> = {
  display: "(value: unknown) => void",
  view: "<T>(value: T) => any",
  html: "any",
  svg: "any",
  md: "any",
  tex: "any",
  dot: "any",
  Inputs: "any",
  Plot: "any",
  d3: "any",
  htl: "any",
  FileAttachment: "any",
  Generators: "any",
  Mutable: "any",
  Promises: "any",
  DuckDBClient: "any",
  invalidation: "Promise<void>",
  visibility: "() => Promise<void>",
  width: "number",
  now: "number",
};

const kindOf = (mode: CellMode) =>
  mode === "ts"
    ? ts.ScriptKind.TS
    : mode === "tsx"
      ? ts.ScriptKind.TSX
      : mode === "jsx"
        ? ts.ScriptKind.JSX
        : ts.ScriptKind.JS;

function bindingNames(name: ts.BindingName, out: string[]) {
  if (ts.isIdentifier(name)) out.push(name.text);
  else for (const e of name.elements) if (!ts.isOmittedExpression(e)) bindingNames(e.name, out);
}

/** The names a cell declares at its top level, and every identifier it uses. */
export function analyzeCell(cell: Cell): { outputs: string[]; references: Set<string> } {
  const sf = ts.createSourceFile(
    `cell.${cell.mode}`,
    cell.code,
    ts.ScriptTarget.Latest,
    false,
    kindOf(cell.mode),
  );
  const outputs: string[] = [];
  for (const s of sf.statements) {
    if (ts.isVariableStatement(s))
      for (const d of s.declarationList.declarations) bindingNames(d.name, outputs);
    else if (
      (ts.isFunctionDeclaration(s) ||
        ts.isClassDeclaration(s) ||
        ts.isEnumDeclaration(s) ||
        ts.isInterfaceDeclaration(s) ||
        ts.isTypeAliasDeclaration(s)) &&
      s.name
    )
      outputs.push(s.name.text);
    else if (ts.isImportDeclaration(s) && s.importClause) {
      const c = s.importClause;
      if (c.name) outputs.push(c.name.text);
      const b = c.namedBindings;
      if (b && ts.isNamespaceImport(b)) outputs.push(b.name.text);
      else if (b) for (const e of b.elements) outputs.push(e.name.text);
    }
  }
  const references = new Set<string>();
  const visit = (n: ts.Node) => {
    if (ts.isIdentifier(n)) references.add(n.text);
    n.forEachChild(visit);
  };
  sf.forEachChild(visit);
  return { outputs, references };
}

/** A generated module and, per checked cell, where its lines start in it. */
export interface CellModule {
  code: string;
  /** Checked cells: the generated module's first line of the cell (1-based), and the cell. */
  segments: { start: number; cell: Cell }[];
  tsx: boolean;
}

/** The module a page's cells are checked as. */
export function cellModule(cells: Cell[]): CellModule {
  const analyzed = cells.map((cell) => ({ cell, ...analyzeCell(cell) }));
  const typed = analyzed.filter((a) => a.cell.mode === "ts" || a.cell.mode === "tsx");
  const declared = new Set(typed.flatMap((a) => a.outputs));

  // Order typed cells so each follows the cells declaring what it uses (document order otherwise;
  // a cycle keeps document order).
  const producer = new Map<string, number>();
  typed.forEach((a, i) => {
    for (const o of a.outputs) if (!producer.has(o)) producer.set(o, i);
  });
  const order: number[] = [];
  const state = new Map<number, "visiting" | "done">();
  const place = (i: number) => {
    if (state.has(i)) return;
    state.set(i, "visiting");
    for (const r of typed[i]?.references ?? []) {
      const p = producer.get(r);
      if (p !== undefined && p !== i && !state.has(p)) place(p);
    }
    state.set(i, "done");
    order.push(i);
  };
  for (let i = 0; i < typed.length; i++) place(i);

  const head: string[] = ["// Generated from a notebook page's cells; checked, never run."];
  for (const [name, type] of Object.entries(BUILTINS))
    if (!declared.has(name)) head.push(`declare const ${name}: ${type};`);
  const untyped = new Set<string>();
  for (const a of analyzed)
    if (a.cell.mode === "js" || a.cell.mode === "jsx")
      for (const o of a.outputs) if (!declared.has(o) && !(o in BUILTINS)) untyped.add(o);
  for (const name of untyped) head.push(`declare const ${name}: any;`);

  const lines = [...head];
  const segments: CellModule["segments"] = [];
  for (const i of order) {
    const cell = typed[i]!.cell;
    segments.push({ start: lines.length + 1, cell });
    lines.push(...cell.code.split("\n"));
    lines.push(";");
  }
  lines.push("export {};");
  return {
    code: `${lines.join("\n")}\n`,
    segments,
    tsx: typed.some((a) => a.cell.mode === "tsx") || analyzed.some((a) => a.cell.mode === "jsx"),
  };
}
