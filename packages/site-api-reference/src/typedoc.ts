// Node only: runs TypeDoc (with its own TypeScript 6.0.3, never the projects' TypeScript 7) over
// one package folder and returns the JSON model `apiPages()` reads.
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { Application, Converter, type JSONOutput, LogLevel, normalizePath } from "typedoc";
import ts from "typescript";

export interface RunTypedocOptions {
  /** The tsconfig, relative to the package folder. Default: `tsconfig.build.json` if present, else `tsconfig.json`. */
  tsconfig?: string;
  /** Problems TypeDoc reports (warnings and errors). */
  log?: (level: "warn" | "error", message: string) => void;
  /**
   * When given, an import of a package that cannot be resolved (nothing installed) does not fail
   * the package: its types are shown unresolved and this is told the import, as
   * `unresolved import '<name>' (<file>:<line>)`, the file relative to the package (a missing
   * `types` library as `unresolved type library '<name>'`). Without it such
   * an import is an error, as any other type error.
   */
  unresolvedImport?: (warning: string) => void;
}

/**
 * "Cannot find module" (2307, 2792), "Could not find a declaration file" (7016) and "Cannot find
 * name 'node:…'. Do you need to install type definitions for node?" (2591): an import of types
 * that are not installed.
 */
const UNRESOLVED_MODULE_CODES = new Set([2307, 2792, 7016, 2591]);
/** "Cannot find type definition file for '<name>'": a `types` library that is not installed. */
const MISSING_TYPE_LIBRARY = 2688;

/** The type library a diagnostic says is not installed, if it is one. */
function missingTypeLibrary(d: ts.Diagnostic): string | undefined {
  if (d.code !== MISSING_TYPE_LIBRARY) return undefined;
  return /'([^']+)'/.exec(ts.flattenDiagnosticMessageText(d.messageText, "\n"))?.[1];
}

/** The bare specifier a diagnostic says cannot be resolved, if it is one (never a relative path). */
function unresolvedSpecifier(d: ts.Diagnostic): string | undefined {
  if (!UNRESOLVED_MODULE_CODES.has(d.code) || !d.file || d.start === undefined) return undefined;
  const literal = d.file.text.slice(d.start, d.start + (d.length ?? 0));
  const name = literal.replace(/^(['"])(.*)\1$/s, "$2");
  return name === literal || name.startsWith(".") || name.startsWith("/") ? undefined : name;
}

/**
 * TypeDoc's JSON for one package: entry points from its `exports` map (the `source` condition
 * first), its README included.
 */
export async function runTypedoc(
  packageDir: string,
  options: RunTypedocOptions = {},
): Promise<JSONOutput.ProjectReflection> {
  const tsconfig =
    options.tsconfig ??
    (existsSync(join(packageDir, "tsconfig.build.json")) ? "tsconfig.build.json" : "tsconfig.json");
  const app = await Application.bootstrapWithPlugins({
    entryPoints: [packageDir],
    entryPointStrategy: "packages",
    packageOptions: {
      tsconfig: join(packageDir, tsconfig),
      compilerOptions: { customConditions: ["source"] },
      readme: join(packageDir, "README.md"),
      // TypeDoc's own check is replaced by the one below (each package is checked with its own
      // options, not the root's): it skips installed dependencies' sources and, when asked,
      // tells unresolved imports apart from other errors.
      skipErrorChecking: true,
    },
    // The merged project's README; its package name is set after conversion (below).
    ...(existsSync(join(packageDir, "README.md")) ? { readme: join(packageDir, "README.md") } : {}),
    plugin: [],
    logLevel: LogLevel.Warn,
    skipErrorChecking: true,
  });
  const failures: string[] = [];
  app.logger.log = (message, level) => {
    if (level === LogLevel.Error) failures.push(message);
    if (level >= LogLevel.Warn) options.log?.(level === LogLevel.Error ? "error" : "warn", message);
  };
  let checkFailed = false;
  const report = options.unresolvedImport;
  // TypeDoc's check, except that a diagnostic in an installed package's file is not the
  // package's (the `source` condition reaches the TypeScript sources some dependencies ship,
  // checked against types they do not install), and, with `unresolvedImport`, an unresolved bare
  // import is a warning.
  app.converter.on(Converter.EVENT_BEGIN, (context) => {
    const errors: ts.Diagnostic[] = [];
    for (const d of context.programs.flatMap((p) => ts.getPreEmitDiagnostics(p))) {
      if (d.file && /[\\/]node_modules[\\/]/.test(d.file.fileName)) continue;
      if (!report) {
        if (d.category === ts.DiagnosticCategory.Error) errors.push(d);
        continue;
      }
      const library = missingTypeLibrary(d);
      if (library !== undefined) {
        report(`unresolved type library '${library}'`);
        continue;
      }
      const name = unresolvedSpecifier(d);
      if (name === undefined) {
        if (d.category === ts.DiagnosticCategory.Error) errors.push(d);
        continue;
      }
      const file = d.file as ts.SourceFile;
      const line = file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1;
      report(
        `unresolved import '${name}' (${relative(packageDir, file.fileName).split("\\").join("/")}:${line})`,
      );
    }
    if (errors.length === 0) return;
    checkFailed = true;
    app.logger.log(
      ts.formatDiagnosticsWithColorAndContext(errors, {
        getCanonicalFileName: (f) => f,
        getCurrentDirectory: () => process.cwd(),
        getNewLine: () => ts.sys.newLine,
      }),
      LogLevel.Error,
    );
  });
  const project = await app.convert();
  if (!project || checkFailed)
    throw new Error(`TypeDoc failed on ${packageDir}: ${failures.join("; ")}`);
  // TypeDoc names the merged project after the package.json it finds above the entry points: in
  // a monorepo that is the repository's root, not the package's.
  project.packageName = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")).name;
  return app.serializer.projectToObject(project, normalizePath(packageDir));
}
